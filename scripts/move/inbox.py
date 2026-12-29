"""Read the office Maildir without touching flags. Only post normalized Move events."""
import datetime as dt
import email.policy
import email.utils
import json
import os
import re
import sys
import urllib.request
from email.parser import BytesParser
from pathlib import Path
from zoneinfo import ZoneInfo

OFFICE = 'info@devreemakelaardij.nl'
AUTHORS = {OFFICE, 'melvin@devreemakelaardij.nl'}
INBOX = Path('/home/DeVreeMakelaardij/mail/devreemakelaardij.nl/info')
TZ = ZoneInfo('Europe/Amsterdam')
MONTHS = 'januari februari maart april mei juni juli augustus september oktober november december'.split()
WEEK = 'maandag dinsdag woensdag donderdag vrijdag zaterdag zondag'.split()
MOVE = re.compile(r'Kopie bezichtigingsaanvraag (.{1,140}?) te (.{1,90}?) bij .+? \[(Z\d{3,16}-\d{3,20})\]', re.I)
SLOT = re.compile(r'(\w+) (\d{1,2}) (\w+) (20\d\d) om (\d{1,2}):(\d\d)')
RELAY = re.compile(r'^from (?:smtp-relay-mailings\.realworks\.nl \(\[31\.134\.205\.102\]\)|smtp-relay-mailings-backup\.realworks\.nl \(\[87\.255\.56\.187\]\)) by server2\.devreewebdevelopment\.nl with esmtps ')

def plain(m):
    part = m.get_body(preferencelist=('plain',))
    if not part:
        raise ValueError()
    return part.get_content().strip()

def parse(m):
    subject = ' '.join(str(m['subject']).split())
    match = MOVE.fullmatch(subject)
    if not match:
        return
    received = ' '.join(str(m['received']).split())
    if not RELAY.match(received) or '(envelope-from <no-reply@move.nl>)' not in received or email.utils.parseaddr(str(m['from']))[1] != 'no-reply@move.nl':
        raise ValueError()
    stamp = email.utils.parsedate_to_datetime(received.rsplit(';',1)[1].strip())
    text = ' '.join(plain(m).split())
    mail = re.findall(r'(?i)\bE-mail:\s*([^\s@]+@[^\s@]+)',text)
    if len(mail)!=1 or 'Gegevens klant' not in text:
        raise ValueError()
    slots = []
    section = text.partition('Voorkeursmomenten')[2].partition('(door op')[0].strip().lower()
    if SLOT.sub('',section).strip(' *•-'):
        section = ''
    for weekday, day, month, year, hour, minute in SLOT.findall(section):
        instant = dt.datetime(int(year),MONTHS.index(month)+1,int(day),int(hour),int(minute),tzinfo=TZ)
        if WEEK[instant.weekday()]!=weekday or not -1 <= (instant.date()-stamp.astimezone(TZ).date()).days <= 90:
            slots = []
            break
        slots.append(instant.strftime('%Y-%m-%dT%H:%M'))
    return dict(action='ingest',sourceKey=match[3],address=match[1],city=match[2],
                email=mail[0].lower(),received=stamp.isoformat(),moments=sorted(set(slots)))

def verified(m, who):
    # Exim's actual authenticated identity, never just the display name or From header.
    top = ' '.join(str(m['received']).split())
    ref = re.search(r' by server2\.devreewebdevelopment\.nl with esmtpsa .*? id ([\w-]{10,40}) for info@devreemakelaardij\.nl;',top)
    if not ref:
        return False
    for log in ('mainlog','mainlog.1'):
        path = Path('/var/log/exim4',log)
        if not path.exists():
            continue
        with path.open(errors='replace') as f:
            for line in f:
                if (' '+ref[1]+' <= '+who+' ') in line and re.search(r' A=[\w-]+:'+re.escape(who)+r' ',line):
                    return True
    return False

def reply(m,check=verified):
    who = email.utils.parseaddr(str(m['from']))[1].lower()
    link = re.fullmatch(r'<move-([a-f0-9]{48})@devreemakelaardij.nl>',str(m['in-reply-to']).strip())
    if not link or who not in AUTHORS or str(m.get('auto-submitted','no')).lower()!='no' or not check(m,who):
        return
    text = plain(m).replace('\r\n','\n')
    # Only strip a fully quoted original. Keep signatures, inline remarks and ambiguous footers.
    lines=text.splitlines()
    body=text
    for i,line in enumerate(lines):
        if line.startswith('>') and all(not x.strip() or x.startswith('>') for x in lines[i:]):
            if re.match(r'^>\s*Ter beoordeling · (?:Move|WhatsApp) · versie \d+\s*$',line) and 'https://kantoor.devreemakelaardij.nl/opvolging/move#' in '\n'.join(lines[i:]):
                before='\n'.join(lines[:i]).strip()
                body=re.sub(r'(?i)\n(?:Op [^\n]+ schreef [^\n]+:|On [^\n]+ wrote:)$','',before).strip()
            break
    if body:
        if len(body)>1500:
            body="Lange reactie van kantoor. Laat de medewerker de hele e-mail controleren."
        return dict(action='reply',notice=link[1],who=who,feedback=body)

def coalesce(answers):
    by_id={}
    for item in answers:
        old=by_id.get(item['notice'])
        if old and old!=item:
            item={**item,'feedback':'Tegenstrijdige reacties op dezelfde versie. Controleer de reacties in de inbox.'}
        by_id[item['notice']]=item
    return list(by_id.values())

def api(data):
    req = urllib.request.Request('http://127.0.0.1:3100/api/opvolging/move',json.dumps(data).encode(),
        {'Content-Type':'application/json','Authorization':'Bearer '+os.environ['MOVE_INBOX']})
    with urllib.request.urlopen(req,timeout=60) as result:
        return json.load(result)

def scan(root=INBOX,live=False):
    found,answers,errors = [],[],0
    now = dt.datetime.now(TZ).timestamp()
    for folder in ('cur','new'):
        for file in (root/folder).iterdir():
            try:
                if not file.name.split('.')[0].isdigit() or float(file.name.split('.')[0]) < max(1797811200,now-30*86400):
                    continue
                with file.open('rb') as f:
                    header=f.read(16384).lower()
                    if b'no-reply@move.nl' not in header and b'<move-' not in header:
                        continue
                    f.seek(0)
                    m=BytesParser(policy=email.policy.default).parsebytes(f.read(2048000))
                row=parse(m)
                if row:
                    found.append(row)
                elif live and (ans:=reply(m)):
                    answers.append(ans)
            except FileNotFoundError:
                continue
            except Exception:
                errors+=1
    print(json.dumps(dict(copies=len(found),slots=sorted(len(x['moments']) for x in found),errors=errors,replies=len(answers))))
    if live:
        failed=False
        for item in sorted(found,key=lambda i:i['received']):
            try:
                print(api(item)['status'])
            except Exception:
                errors+=1
                failed=True
        for item in coalesce(answers):
            try:
                if failed and item['feedback'].strip().lower()=='akkoord':
                    continue
                print(api(item)['status'])
            except Exception:
                errors+=1
        print(api({'action':'notify'})['status'])
    return int(errors>0)

if __name__=='__main__':
    sys.exit(scan(live=sys.argv[1:]==['--run']))
