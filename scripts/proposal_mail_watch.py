#!/usr/bin/env python3
"""Read only local Maildirs. A signal always requires human verification.

Input and output are one JSON document each, never a mail body or a URL on
stdout. Exit 2 means the result is unusable, including for negative conclusions.
"""
from dataclasses import dataclass
import hashlib
import json
import os
import re
import signal
import stat
import sys
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesHeaderParser, BytesParser
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

BASE = Path("/home/DeVreeMakelaardij/mail")
MAILDIRS = tuple(BASE / folder for folder in (
    "devreemakelaardij.nl/melvin", "devreemakelaardij.nl/info",
    "connect.devreemakelaardij.nl/track"))
UTC = timezone.utc
DAYS, MAX_FILES, MAX_SECONDS = 90, 80000, 25
MAX_INPUT, MAX_HEADER = 512 * 1024, 128 * 1024
MAX_MESSAGE, MAX_TOTAL = 40 * 1024**2, 128 * 1024**2
OWN = re.compile(r"@(?:[\w.-]+\.)?devreemakelaardij\.nl$", re.I)
LINK = re.compile(
    r"https://(?:www\.|kantoor\.)?devreemakelaardij\.nl/voorstel/"
    r"([a-zA-Z0-9_-]{43})(?![a-zA-Z0-9_/-])", re.I)
FORWARD = re.compile(
    r"(?i)(?:^|\s)(?:fw|fwd|doorst|doorgestuurd|doorsturen|tr)\s*:|"
    r"automatisch(?:e)? (?:antwoord|beantwoording)|afwezigheidsbericht|out of office|auto.?reply")
QUOTE = re.compile(
    r"(?im)^[ \t]*(?:>|[-_]{3,}|(?:van|from|verzonden|sent|aan|to|onderwerp|subject)\s*:|"
    r"(?:op|on)\s.{0,480}\b(?:schreef|wrote)\b|begin (?:forwarded|doorgestuurd)|"
    r"met vriendelijke groet(?:en)?\b|verzonden vanaf\b|sent from\b)")
DOUBT = re.compile(
    r"\?|\b(?:niet|geen|nooit|noch|niets|nog|als|indien|of|mits|tenzij|zouden?|"
    r"misschien|wellicht|mogelijk|voorlopig|waarschijnlijk|eventueel|twijfel\w*|"
    r"overwe[eg]\w*|voornemen|voorkeur|voorwaard\w*|vergissing|correctie|"
    r"terugkomen|herzie\w*|veranderen|akkoord|herroep\w*|ongedaan|voorbeeld|"
    r"annul\w*|intrek\w*|trek(?:ken)? [^.!?]{1,60} in|corrige\w*|vergis\w*|verval\w*|"
    r"citaat|aankoop|huur|hypotheek|doorgestuurd|forwarded|spijt|foutje|"
    r"voorheen|destijds|eerder|toentertijd|vorige|inmiddels toch weer)\b")
BROKER = r"(?:een )?(?:andere (?:verkoop)?makelaar|ander makelaarskantoor)"
REPLY = re.compile(r"^\s*(?:re|aw|antw)\s*:", re.I)
SUBJECT = re.compile(rb"(?im)^subject:[^\n]*(?:\n[ \t][^\n]*)*")
PREFIX = r"(?:^|[.!;,\n]) *(?:(?:helaas|uiteindelijk|inmiddels|toch|daarom|nu|na lang nadenken) )?"
ADVERBS = r"(?:(?:uiteindelijk|helaas|toch|inmiddels|definitief|nu|wel) ){0,3}"
HAVE = r"(?:(?:wij|we) hebben|ik heb|hebben (?:wij|we)|heb ik) "
CHOOSE = r"(?:(?:wij|we) kiezen|ik kies|kiezen (?:wij|we)|kies ik) "
GO = r"(?:(?:wij|we) gaan|ik ga|gaan (?:wij|we)|ga ik) "
CHOICE = re.compile(
    PREFIX + "(?:" +
    HAVE + ADVERBS + "(?:gekozen voor " + BROKER + "|voor " + BROKER + " gekozen|"
    "met " + BROKER + " in zee gegaan|besloten (?:om )?met " + BROKER + " (?:in zee|verder) te gaan)|" +
    CHOOSE + ADVERBS + "voor " + BROKER + "|" +
    GO + ADVERBS + "met " + BROKER + r" (?:in zee|verder))(?=$|[.!;,\n]| omdat )")
ASSIGNMENT = re.compile(
    PREFIX + HAVE + ADVERBS +
    r"(?:gekozen|besloten) om de (?:verkoop)?opdracht bij "
    r"(?P<broker>(?:[\w&’'.-]+ ){1,5}makelaars) (?:neer )?te leggen(?=$|[.!;,\n]| omdat | aangezien )")


def norm(value):
    return " ".join(unicodedata.normalize("NFC", value).casefold().split())


def address_pattern(address):
    # Do not let 12 match 12A, 12-2, 12 B or an address range.
    m = re.fullmatch(r"(.+?) ([1-9]\d{0,4})(?:[ -]?([a-z]{1,3}))?", norm(address))
    if not m:
        return None
    street, number, suffix = m.groups()
    tail = r"[ -]?" + re.escape(suffix) if suffix else ""
    return re.compile(r"(?<![\w-])" + re.escape(street) + " " + number + tail +
                      r"(?=$|[.,;:)\]]| (?:(?:te|in|betreft|is|voor|uit|wordt|van|en)\b|"
                      r"\d{4} ?[a-z]{2}\b|[|.,;:]))")


@dataclass(frozen=True)
class Target:
    key: str
    since: datetime
    pattern: object
    hashes: frozenset
    waiting: bool
    unique: frozenset


def prepare(data, now):
    offers, waiting = data["items"], data.get("waiting", [])
    if not isinstance(offers, list) or not isinstance(waiting, list) or len(offers)+len(waiting)>500:
        raise ValueError()
    by_sender, targets, seen, known_hashes = {}, [], set(), set()
    for is_waiting, group in ((False, offers), (True, waiting)):
        for item in group:
            key = item["projectId" if is_waiting else "proposalId"]
            stamp = item["verbalAgreementAt" if is_waiting else "createdAt"]
            since = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            emails = item["emails"]
            unique = item.get("uniqueEmails", []) if is_waiting else []
            hashes = item["tokenHashes"] if is_waiting else [item["tokenHash"]]
            if (not isinstance(key, str) or not re.fullmatch(r"[\w-]{1,100}", key)
                    or (is_waiting,key) in seen or since.tzinfo is None or since > now
                    or not all(isinstance(a, list) for a in (emails, unique, hashes))):
                raise ValueError()
            seen.add((is_waiting,key))
            digests = frozenset(h.lower() for h in hashes)
            if known_hashes & digests or any(not re.fullmatch("[0-9a-f]{64}", h) for h in digests):
                raise ValueError()
            known_hashes.update(digests)
            record = Target(key, since, address_pattern(item["address"]), digests, is_waiting,
                            frozenset(x.strip().casefold() for x in unique))
            targets.append(record)
            for sender in set(x.strip().casefold() for x in emails):
                if not re.fullmatch(r"[^<>\s@]+@[^<>\s@]+", sender) or OWN.search(sender):
                    continue
                by_sender[sender] = record if sender not in by_sender else None
    return by_sender, targets


class VisibleText(HTMLParser):
    """Do not fetch anything. Stop at a quoted or forwarded HTML fragment."""
    def __init__(self):
        super().__init__()
        self.parts, self.hidden, self.stopped = [], 0, False

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        cls = str(props.get("class")) + " " + str(props.get("id"))
        if (tag == "blockquote" or "hidden" in props or
                re.search(r"display\s*:\s*none|visibility\s*:\s*hidden", str(props.get("style")), re.I) or re.search(
                r"gmail_quote|gmail_attr|yahoo_quoted|divRplyFwdMsg|moz-cite|OutlookMessageHeader", cls, re.I)):
            self.stopped = True
        if tag in ("script", "style", "head"):
            self.hidden += 1
        if tag in ("p","br","div","li","tr","hr"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "head") and self.hidden:
            self.hidden -= 1

    def handle_data(self, data):
        if not self.stopped and not self.hidden:
            self.parts.append(data)


def choice(text):
    fresh = QUOTE.split(text, 1)[0].strip()
    plain = norm(fresh)
    if not plain or re.search(r'["“”«»]', fresh):
        return False
    doubt = DOUBT.search(plain)
    if doubt:
        # A separate sentence ending in "niet vergeten." does not negate
        # a completed, explicit assignment with a price comparison. Keep
        # every other doubt marker, including any second negation, binding.
        statement = ASSIGNMENT.search(plain)
        if not (statement and statement.end() < doubt.start()
                and re.match(r"niet vergeten(?:[.!]|$)", plain[doubt.start():])
                and not DOUBT.search(plain, doubt.end())
                and re.search(r"\bkosten\b[^.!?]{0,160}\blager\b[^.!?]{0,80}[.!]",
                              plain[statement.end():doubt.start()])):
            return False
    for form in (plain, "\n".join(norm(line) for line in fresh.splitlines())):
        if CHOICE.search(form):
            return True
        assignment = ASSIGNMENT.search(form)
        if assignment:
            name = re.sub(r"[\W_]", "", assignment["broker"])
            return not re.search(r"vree|melvin|jullie|jouw|onze|uw|deze|dezelfde|eigen", name)
    return False


# A reply is a prompt for staff to read the email. It never advances a sale.
SALE = re.compile(
    r"\b(?:verkoop\w*|verkopen|te koop|in de verkoop|opdracht tot dienstverlening|"
    r"opdracht tot verkoop|andere makelaar|courtage|vraagprijs|funda|woningfotograaf|"
    r"volgende stap(?:pen)?|vervolgstap(?:pen)?|vervolgafspraak|"
    r"(?:willen|kunnen|mogen|graag|laten|gaan|kan|mag|kun|kunt|klaar om) "
    r"(?:(?:jullie|je|wij|we|ik|graag|nu|toch|alvast|te|wel|echt|niet|met de verkoop) ){0,5}"
    r"(?:starten|opstarten|beginnen|verdergaan|verder gaan|van start|aan de slag|verder met jullie)"
    r"(?=$|[.,?!;]| met (?:de |onze )?(?:woning|verkoop|opdracht|fotograaf)\b)|"
    r"(?:start|begin) (?:maar|gerust)|groen licht|startsein|startdatum)\b")
FOLLOW_UP = re.compile(
    r"\b(?:akkoord|starten|beginnen|uitstel\w*|wachten|afspraak|fotograaf|inplannen|"
    r"documenten|stukken|bijlage\w*|onderteken\w*|getekend|handtekening|opdracht|"
    r"besloten|toestemming|vragen?|terugbellen|bellen|bereikbaar|wanneer|"
    r"maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)\b")
UNRELATED = re.compile(
    r"\b(?:verkeerd\w* (?:adres|ontvanger|persoon|geadresseerd|verstuurd|mail|bericht)|"
    r"niet voor (?:mij|ons|jou|jullie|u) (?:bestemd|bedoeld)|vergissing|"
    r"automatisch\w* (?:antwoord|bericht|aangemaakt|verzonden)|afwezig\w*|"
    r"vacation|autoreply|ontvangstbevestiging|doorgestuurd|forwarded|"
    r"verkeerde (?:woning|huis|dossier)|ander(?:e)? (?:woning|huis|dossier)|"
    r"aankoop\w*|taxatie\w*|hypotheek\w*|huur\w*|bezichtiging\w*|bieding\w*)\b")


def waiting_reply(text, content, subject, target, sender, hashes, kind):
    fresh = QUOTE.split(text, 1)[0].strip()
    plain = norm(fresh)
    title = norm(subject)
    if (not plain or re.search(r'["“”«»]', fresh) or FORWARD.search(plain)
            or UNRELATED.search(title+" "+plain)):
        return False
    # Match the subject or the sender's own words, never the address quoted
    # from an earlier message. A different number or address blocks fallback.
    lines = [title] + [norm(line) for line in fresh.splitlines()]
    exact = bool(target.pattern and any(target.pattern.search(line) for line in lines))
    remaining = " ".join(target.pattern.sub(" ", line) if target.pattern else line for line in lines)
    remaining = re.sub(r"\b(?:op|vanaf|per) \d{1,2} (?:januari|februari|maart|april|mei|juni|"
                       r"juli|augustus|september|oktober|november|december)(?: \d{4})?\b"," ",remaining)
    if re.search(r"\b[^\W\d_][\w.'’-]* +\d{1,5}[a-z]{0,3}\b|\b\d{4} ?[a-z]{2}\b", remaining):
        return False
    if hashes:
        if len(hashes)!=1 or not hashes <= target.hashes:
            return False
    elif kind == "verify_sender" or "/voorstel/" in content.casefold():
        return False
    substantive = bool(SALE.search(plain))
    if not exact and not hashes:
        return (sender in target.unique and substantive and
                not re.search(r"\d|https?://|www\.", title+" "+plain))
    return substantive or bool(FOLLOW_UP.search(plain))


def matches(message, subject, target, sender, kind):
    part = message.get_body(preferencelist=("plain", "html"))
    if part is None or part.get_content_disposition() == "attachment":
        return False
    content = part.get_content()
    if len(content) > 512_000:
        raise ValueError()
    if not content or "\ufffd" in content:
        return False
    if part.get_content_type() == "text/html":
        parser = VisibleText()
        parser.feed(content)
        parser.close()
        text = "".join(parser.parts)
    else:
        text = content
    # Links may occur in the quoted *proposal*. The decision itself must be new.
    hashes = {hashlib.sha256(t.encode()).hexdigest() for t in LINK.findall(content)}
    if target.waiting:
        return waiting_reply(text, content, subject, target, sender, hashes, kind)
    if not choice(text):
        return False
    if hashes or kind == "verify_sender":
        return hashes == target.hashes
    pattern = target.pattern
    return bool(pattern and (pattern.search(norm(subject)) or
                          any(pattern.search(norm(line)) for line in QUOTE.split(text, 1)[0].splitlines())))


def received(headers, by_sender, targets, delivery, now):
    if (len(headers.get_all("From", [])) != 1 or len(headers.get_all("Date", [])) != 1 or
            len(headers.get_all("Subject", [])) > 1 or
            headers.get("Auto-Submitted", "no").strip().lower() != "no" or
            any(k in headers for k in ("List-Id","X-Autoreply","X-Autorespond","Resent-From")) or
            headers.get("Precedence", "").lower() in {"bulk","junk","list"} or
            FORWARD.search(str(headers.get("Subject", "")))):
        return None
    sender = headers["From"]
    if sender.defects or len(sender.addresses) != 1:
        return None
    address = sender.addresses[0].addr_spec.casefold()
    if OWN.search(address) or not re.fullmatch(r"[^<>\s@]+@[^<>\s@]+", address):
        return None
    if address in by_sender:
        item = by_sender[address]
        kind = "reply" if item and item.waiting else "other_broker"
    else:
        subject = norm(str(headers.get("Subject", "")))
        if not (REPLY.match(subject) or headers.get("In-Reply-To")):
            return None
        candidates = [r for r in targets if r.hashes and r.pattern and r.pattern.search(subject)]
        if len(candidates) != 1:
            return None
        item = candidates[0]
        kind = "verify_sender"
    if not item:
        return None
    for key in ("Reply-To","Sender"):
        if key in headers and (len(headers.get_all(key)) != 1 or
                [x.addr_spec.casefold() for x in headers[key].addresses] != [address]):
            return None
    try:
        sent = parsedate_to_datetime(str(headers["Date"]))
        if headers.get("Received"):
            delivery = parsedate_to_datetime(str(headers["Received"]).rsplit(";",1)[-1].strip())
        if not (item.since < sent <= now and max(item.since, now-timedelta(days=DAYS)) < delivery <= now):
            return None
    except (ValueError,TypeError,OverflowError):
        return None
    return item, delivery.astimezone(UTC), kind, address



def read_header(handle):
    head = bytearray()
    while len(head) <= MAX_HEADER:
        line = handle.readline(MAX_HEADER + 1)
        if not line or line in (b"\n", b"\r\n"):
            return bytes(head) + line
        head.extend(line)
    raise ValueError()


def scan(data, maildirs=MAILDIRS, now=None):
    now = now or datetime.now(UTC)
    senders, targets = prepare(data, now)
    if not targets:
        return {"signals":[], "waitingSignals":[]}
    cutoff = max(now-timedelta(days=DAYS), min(r.since for r in targets)).timestamp()
    start = time.monotonic()
    # Voor de gebruikelijke ASCII-adressen slechts headers met een mogelijke
    # afzender ontleden. Definitieve identiteit altijd via de MIME-parser.
    ascii_addresses = all(key.isascii() for key in senders)
    needles = [key.encode() for key in senders] if ascii_addresses else []
    offers, waiting = {}, {}
    count = total = 0
    # Never follow links, change Maildir flags or use a writable IMAP connection.
    mode = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NOATIME", 0)
    for root in maildirs:
        if root.is_symlink():
            raise ValueError()
        for folder in ("new","cur"):
            directory = root / folder
            fd = os.open(directory, mode | os.O_DIRECTORY)
            try:
                with os.scandir(fd) as entries:
                    for entry in entries:
                        count += 1
                        if count > MAX_FILES or time.monotonic() - start > MAX_SECONDS:
                            raise TimeoutError()
                        if entry.name.startswith(".") or "T" in entry.name.partition(":2,")[2]:
                            continue
                        info = entry.stat(follow_symlinks=False)
                        if not stat.S_ISREG(info.st_mode):
                            raise ValueError()
                        if info.st_mtime < cutoff:
                            continue
                        with os.fdopen(os.open(entry.name, mode | os.O_NONBLOCK, dir_fd=fd), "rb") as f:
                            if not os.path.samestat(info,os.fstat(f.fileno())):
                                raise ValueError()
                            head = read_header(f)
                            if ascii_addresses:
                                lower = head.lower()
                                if not any(key in lower for key in needles):
                                    sub = SUBJECT.search(head)
                                    if not sub:
                                        continue
                                    raw_sub = sub.group()
                                    if raw_sub.isascii() and b"=?" not in raw_sub:
                                        subject = norm(raw_sub[8:].decode("ascii"))
                                        if not (REPLY.match(subject) or b"\nin-reply-to:" in lower):
                                            continue
                                        if not any(r.hashes and r.pattern and r.pattern.search(subject) for r in targets):
                                            continue
                            headers = BytesHeaderParser(policy=policy.default).parsebytes(head)
                            result = received(headers, senders, targets, datetime.fromtimestamp(info.st_mtime, UTC), now)
                            if not result:
                                continue
                            target, at, kind, sender = result
                            total += info.st_size
                            if total > MAX_TOTAL or info.st_size > MAX_MESSAGE:
                                raise ValueError()
                            raw = head + f.read(MAX_MESSAGE+1)
                            if len(raw) != info.st_size:
                                raise ValueError()
                        message = BytesParser(policy=policy.default).parsebytes(raw)
                        if matches(message, str(headers.get("Subject","")), target, sender, kind):
                            hits = waiting if target.waiting else offers
                            pid = target.key
                            if pid not in hits or at > hits[pid][0] or (
                                    at == hits[pid][0] and kind == "verify_sender"):
                                hits[pid] = at, kind
            finally:
                os.close(fd)
    def signals(rows, key):
        return [{key:pid,"receivedAt":at.isoformat().replace("+00:00","Z"),"kind":kind}
                for pid,(at,kind) in sorted(rows.items())]
    return {"signals":signals(offers, "proposalId"), "waitingSignals":signals(waiting, "projectId")}


def stop(*_):
    raise TimeoutError()


def main():
    signal.signal(signal.SIGALRM, stop)
    signal.alarm(MAX_SECONDS)
    try:
        raw = sys.stdin.buffer.read(MAX_INPUT + 1)
        if len(raw) > MAX_INPUT:
            raise ValueError()
        result = scan(json.loads(raw))
    except Exception:
        print("Mailcontrole onvolledig", file=sys.stderr)
        return 2
    finally:
        signal.alarm(0)
    print(json.dumps(result, separators=(",",":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
