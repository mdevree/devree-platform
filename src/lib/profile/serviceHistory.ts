import { isMailNote } from "../viewingFollowUpContext";
import { localStamp } from "../office/time";

type Note = { id: number; type?: string; text: string; dateTime: string };
type Mail = {
  id: number;
  at: Date;
  subject: string;
  direction: "ontvangen" | "verzonden" | "onbekend";
  text: string;
};
const senderLine = /^Van:[ \t]*([^\n]+)$/im;
const recipientLine = /^Aan:[ \t]*([^\n]+)$/im;

// Only attribute a message to this person when the note and its envelope agree.
// Quotes, automatic replies, outbound templates and signatures are not wishes.
export function serviceMail(notes: Note[], email: string, since: Date) {
  const result: Mail[] = [];
  for (const n of notes) {
    if (n.type !== "email" && !isMailNote(n.text)) continue;
    const at = new Date(n.dateTime);
    if (!Number.isFinite(+at)) throw Error("Ongeldige maildatum");
    if (at < since) continue;
    const plain = n.text
      .replace(/<br\s*\/?>|<\/p>/gi, "\n")
      .replace(/&nbsp;/gi, " ")
      .replace(/\r/g, "")
      .replace(/<([^<>\s]+@[^<>\s]+)>/g, " $1 ")
      .replace(/<[^>]*>/g, "")
      .trim();
    const direction =
      /^(?:📧|✉️?|📩|📤|📨)?\s*e-?mail\s+(ontvangen|van|verzonden|verstuurd|naar)\b/i.exec(
        plain,
      )?.[1];
    const inbound = /^(?:ontvangen|van)$/i.test(direction || "");
    const [header, ...rest] = plain.split(/^Onderwerp:[^\n]*\n/im);
    const contactLine =
      (inbound ? senderLine : recipientLine).exec(header)?.[1] || "";
    const addresses = contactLine.match(/[^\s<>,;]+@[^\s<>,;]+/g) || [];
    if (
      !direction ||
      !rest.length ||
      !email ||
      addresses.length !== 1 ||
      addresses[0].toLowerCase() !== email.trim().toLowerCase()
    ) {
      result.push({
        id: n.id,
        at,
        subject: "",
        direction: "onbekend",
        text: "",
      });
      continue;
    }
    const subject = plain.match(/^Onderwerp:[ \t]*([^\n]*)/im)?.[1] || "";
    if (
      /^(?:automatisch antwoord|out of office|afwezigheidsmelding|automatic reply)\b/i.test(
        subject,
      )
    )
      continue;
    const text = ("\n" + rest[0])
      .split(
        /\n\s*(?:Van:|From:|Op [^\n]+(?:schreef|geschreven)|On [^\n]+ wrote|[-_]{2,}|>|&gt;|Met vriendelijke groet|Hartelijke groet|Verzonden vanaf)/i,
      )[0]
      .trim();
    result.push({
      at,
      subject,
      id: n.id,
      direction: inbound ? "ontvangen" : "verzonden",
      text,
    });
  }
  return result.sort((a, b) => +b.at - +a.at);
}
export function mailSelection(sorted: Mail[]) {
  // Multiple imports of the same mail minute must not hide another recent reply.
  // Keep the original notes for audit, holds and reapproval.
  const seen = new Set<string>();
  const unique = sorted.filter((m) => {
    if (m.direction === "onbekend" || !m.text) return true;
    const k = JSON.stringify([m.at, m.direction, m.subject, m.text]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Reserve space for each direction, even after several outbound confirmations.
  return unique.filter(
    (m, i) =>
      unique.slice(0, i).filter((x) => x.direction === m.direction).length <
      (m.direction === "onbekend" ? 1 : 3),
  );
}

type Meeting = {
  mauticContactId?: number | null;
  agbegin: Date | null;
  agstatus: string | null;
  agtype: string | null;
  aglocation: string | null;
};
export function serviceAgenda(meetings: Meeting[], now: Date) {
  const active = meetings.filter(
    (a) => a.agbegin && !/geannuleerd|vervallen|cancel/i.test(a.agstatus || ""),
  );
  const future = active
    .filter((a) => a.agbegin! >= now)
    .sort((a, b) => +a.agbegin! - +b.agbegin!);
  const past = active
    .filter((a) => a.agbegin! < now)
    .sort((a, b) => +b.agbegin! - +a.agbegin!);
  const agenda = [...future.slice(0, 6), ...past.slice(0, 6)].map((a) => ({
    datum: a.agbegin,
    soort: a.agtype,
    status: a.agstatus || "onbekend",
    komend: a.agbegin! >= now,
  }));
  return { agenda, future, past };
}
export function officeSummary(
  mail: Mail[],
  agenda: ReturnType<typeof serviceAgenda>,
) {
  const facts = [];
  const date = (d: Date) =>
    localStamp(d).slice(0, 10).split("-").reverse().join("-");
  for (const dir of ["ontvangen", "verzonden"]) {
    const last = mail.find((m) => m.direction === dir);
    if (last) facts.push("Mail " + dir + " op " + date(last.at));
  }
  const next = agenda.future[0];
  if (next)
    facts.push(
      "Volgende afspraak op " +
        date(next.agbegin!) +
        " (" +
        (next.agstatus === "Definitief" ? "definitief" : "nog controleren") +
        ")",
    );
  else if (agenda.past.length)
    facts.push(
      "Laatste agendavermelding op " +
        date(agenda.past[0].agbegin!) +
        " (aanwezigheid onbekend)",
    );
  return facts.length ? " " + facts.join(". ") + "." : "";
}
export function mentions(text: string, topic: string) {
  const norm = (s: string) =>
    s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  const escaped = norm(topic).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    !!escaped &&
    new RegExp(
      "(^|[^\\p{L}\\p{N}])" +
        escaped +
        "(?![\\p{L}\\p{N}/-]| [a-z](?:\\d+)?(?:$|[^\\p{L}\\p{N}]))",
      "u",
    ).test(norm(text))
  );
}

export function relevantMeeting(meetings: Meeting[], topics: string[]) {
  return meetings.find(
    (a) =>
      /bezicht|aankoop|zoekgesprek/i.test(a.agtype || "") ||
      topics.some((t) => mentions(a.aglocation || "", t)),
  );
}

export function reviewContactRequest(text: string) {
  return /\b(?:geen (?:verder(?:e)? )?contact|niet (?:meer )?(?:bellen|appen|benaderen|mailen|contacten)|met rust|stop met (?:bellen|appen|mailen))\b/i.test(
    text,
  );
}
