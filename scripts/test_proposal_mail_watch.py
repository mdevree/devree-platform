"""Synthetic fixtures only. No production Maildir, database, network or test mail."""
import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import format_datetime
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("watch", Path(__file__).with_name("proposal_mail_watch.py"))
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)

NOW = datetime(2026, 12, 12, 9, tzinfo=timezone.utc)
SENT = NOW - timedelta(hours=5)
TOKEN = "B" * 43
LINK = "https://www.devreemakelaardij.nl/voorstel/" + TOKEN
CHOICE = "Wij hebben gekozen voor een andere makelaar."
CUSTOMER = "klant@example.invalid"
SUBJECT = "Re: Verkooppresentatie Teststraat 12 B te Voorbeeldstad"


def mail(text=CHOICE, subject=SUBJECT, sender=CUSTOMER, date=SENT, html=False):
    m = EmailMessage()
    m["From"],m["To"],m["Subject"] = sender,"melvin@devreemakelaardij.nl",subject
    m["Date"] = format_datetime(date)
    m["Message-ID"] = "<fictief@example.invalid>"
    m.set_content(text,subtype="html" if html else "plain")
    return m


class WatchTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for folder in ("new", "cur"):
            (self.root / folder).mkdir()
        self.item = dict(proposalId="test-id", createdAt=(NOW-timedelta(days=1)).isoformat(),
                         address="Teststraat 12b", emails=[CUSTOMER],
                         tokenHash=hashlib.sha256(TOKEN.encode()).hexdigest())

    def put(self, m, path="new/brief", at=SENT):
        f = self.root / path
        f.write_bytes(m.as_bytes())
        os.utime(f,(at.timestamp(),at.timestamp()))
        return f

    def scan(self, items=None):
        return w.scan({"items":items if items is not None else [self.item]},[self.root],NOW)["signals"]

    def test_exact_identity_and_duplicate_no_personal_data_or_edits(self):
        first = self.put(mail(sender="Testpersoon <KLANT@example.invalid>"))
        copy = self.put(mail(),"cur/brief:2,S")
        before = [(p,p.read_bytes(),p.stat().st_mtime_ns) for p in (first,copy)]
        a = self.scan()
        self.assertEqual(a,[{"proposalId":"test-id","receivedAt":"2026-12-12T04:00:00Z","kind":"other_broker"}])
        self.assertEqual(a,self.scan())
        self.assertEqual(before,[(p,p.read_bytes(),p.stat().st_mtime_ns) for p in (first,copy)])
        self.assertNotIn(CUSTOMER,json.dumps(a))

    def test_address_strict(self):
        for suffix in ("12","12-2","12 A","120B","12B-1","12b 2","12BIS","12B/2"):
            with self.subTest(suffix=suffix):
                self.put(mail(subject="Re: Teststraat "+suffix+" te Voorbeeldstad"))
                self.assertEqual(self.scan(),[])
        self.put(mail())
        self.assertFalse(self.scan([{**self.item,"address":"Teststraat 12"}]))
        self.put(mail(subject="Re: Nieuwteststraat 12B"))
        self.assertFalse(self.scan())
        self.put(mail(subject="Voorstel Teststraat 12-B, 1234 AB Voorbeeldstad"))
        self.assertTrue(self.scan())

    def test_no_identity_inference(self):
        for addr in ("klant+alias@example.invalid","ander@example.invalid",CUSTOMER+", ander@example.invalid"):
            self.put(mail(sender=addr))
            self.assertFalse(self.scan())
        self.put(mail(sender="info@devreemakelaardij.nl"))
        self.assertFalse(self.scan([{**self.item,"emails":["info@devreemakelaardij.nl"]}]))
        self.put(mail())
        self.assertFalse(self.scan([self.item,{**self.item,"proposalId":"other","tokenHash":"a"*64}]))
        m=mail()
        m["Reply-To"]="ander@example.invalid"
        self.put(m)
        self.assertFalse(self.scan())

    def test_date_boundaries_and_arrival(self):
        for dt in (NOW, NOW-timedelta(days=1), NOW+timedelta(days=1)):
            self.put(mail(date=dt))
            if dt != NOW:
                self.assertFalse(self.scan())
        self.put(mail(),at=NOW-timedelta(days=91))
        self.assertFalse(self.scan())
        m=mail()
        m["Received"]="by mx.example.invalid; "+format_datetime(NOW-timedelta(days=2))
        self.put(m)
        self.assertFalse(self.scan())
        m=mail()
        m["Received"]="by mx.example.invalid; "+format_datetime(SENT+timedelta(seconds=30))
        self.put(m)
        self.assertEqual(self.scan()[0]["receivedAt"],"2026-12-12T04:00:30Z")

    def test_confirmed_choice_and_html(self):
        for text in ("Helaas hebben wij gekozen voor een andere makelaar.",
                     "Wij hebben voor een andere makelaar gekozen.",
                     "Ik kies voor een andere verkoopmakelaar.",
                     "We gaan met een andere makelaar in zee.",
                     "We hebben besloten om met een andere makelaar verder te gaan.",
                     "Ik heb gekozen om de opdracht bij Test Makelaars neer te leggen omdat de kosten bij hen lager zijn.",
                     "Ik heb gekozen om de opdracht bij Test Makelaars te leggen omdat de kosten bij hen lager zijn.",
                     "Wij hebben besloten om met een andere makelaar in zee te gaan.",
                     "We hebben gekozen voor een ander makelaarskantoor."):
            with self.subTest(text=text):
                self.put(mail("Beste medewerker,\n\n"+text+"\n\nMet vriendelijke groet,\nTest"))
                self.assertTrue(self.scan())
        self.put(mail("<p>"+CHOICE+"</p><blockquote>Andere inhoud?</blockquote>",html=True))
        self.assertTrue(self.scan())

    def test_thread_link(self):
        self.put(mail(CHOICE+"\n\n> "+LINK,subject="Re: Uw voorstel"))
        self.assertTrue(self.scan())
        self.put(mail(CHOICE+"\n\n> "+LINK.replace("www.","extern."),subject="Re: Uw voorstel"))
        self.assertFalse(self.scan())
        self.put(mail(CHOICE+"\n\n> "+LINK.replace(TOKEN,"A"*43)))
        self.assertFalse(self.scan())
        self.put(mail(CHOICE+"\n\n> "+LINK+"\n> "+LINK.replace(TOKEN,"A"*43)))
        self.assertFalse(self.scan())

    def test_unrelated_negation_only_after_completed_assignment(self):
        body = ("Ik heb gekozen om de opdracht bij Test Makelaars neer te leggen "
                "omdat de kosten bij hen lager zijn.")
        note = " Dat zal ik niet vergeten."
        self.put(mail(body+note+"\n> "+LINK,sender="other@example.invalid"))
        self.assertEqual(self.scan()[0]["kind"], "verify_sender")
        for text in (note+body, body[:-1]+note, body+note+" Ik twijfel toch.",
                     body+note+" Ik trek de opdracht in.", body+note+" Ik annuleer.",
                     body+note+" Dat klopt niet.", body+" Niet vergeten om te herroepen.",
                     body.replace("lager","hoger")+note, CHOICE+note,
                     body.replace("Test","De Vree")+note,
                     body.replace("gekozen","niet gekozen")+note):
            with self.subTest(text=text):
                self.put(mail(text+"\n> "+LINK,sender="other@example.invalid"))
                self.assertFalse(self.scan())

    def test_verify_sender_requires_all_signals(self):
        body = "Ik heb gekozen om de opdracht bij Test Makelaars neer te leggen omdat de kosten lager zijn."
        other = "ander@example.invalid"
        quoted = "\n\nOp 1 december schreef Test:\n> "+LINK
        self.put(mail(body+quoted,sender=other))
        expected = [{"proposalId":"test-id","receivedAt":"2026-12-12T04:00:00Z","kind":"verify_sender"}]
        self.assertEqual(self.scan(),expected)
        self.assertEqual(self.scan([{**self.item,"emails":[]}]),expected)
        self.assertFalse(self.scan([self.item,{**self.item,"proposalId":"b","tokenHash":"a"*64}]))
        m = mail(body+quoted,sender=other,subject=SUBJECT[4:])
        m["In-Reply-To"] = "<fictief@example.invalid>"
        self.put(m)
        self.assertEqual(self.scan(),expected)
        for bad in (mail(body,sender=other),
                    mail(body+quoted.replace(TOKEN,"A"*43),sender=other),
                    mail(body+quoted,subject=SUBJECT[4:],sender=other),
                    mail(body+quoted,subject="Re: Teststraat 12",sender=other),
                    mail(body+quoted,subject="Re: Teststraat 12 C",sender=other),
                    mail(body+quoted,sender="info@devreemakelaardij.nl"),
                    mail(body+quoted,sender="track@connect.devreemakelaardij.nl"),
                    mail(body+quoted,sender=other,date=NOW-timedelta(days=2)),
                    mail("Bedankt.\n> "+body+quoted,sender=other)):
            self.put(bad)
            self.assertFalse(self.scan())
        with patch.object(w,"MAX_MESSAGE",1):
            self.put(mail(body+quoted,sender=other,subject="Re: Teststraat 12 A"))
            self.assertFalse(self.scan())

    def test_no_speculation_or_quoted_decisions(self):
        for text in ("Wij hebben niet voor een andere makelaar gekozen.",
                     "Wij hebben voor een andere makelaar een afspraak.",
                     "Misschien gaan wij met een andere makelaar in zee.",
                     "Onze buren hebben voor een andere makelaar gekozen.",
                     "Wij gaan met een andere makelaar in zee?",
                     "Ik heb gekozen om de opdracht bij De Vree Makelaars neer te leggen.",
                     "Ik heb gekozen om de opdracht bij DeVree Makelaars te leggen.",
                     "Hij zei: "+CHOICE,
                     CHOICE+" Maar dat klopt niet.",
                     CHOICE+" Dat geldt alleen voor de aankoop.",
                     "Ik twijfel nog. "+CHOICE, "Als voorbeeld: "+CHOICE,
                     "Van: iemand\n"+CHOICE, "Op 1 december schreef Piet:\n"+CHOICE,
                     "Prima.\n> "+CHOICE, "“"+CHOICE+"”","Opdracht nog in beraad."):
            with self.subTest(text=text):
                self.put(mail(text))
                self.assertFalse(self.scan())
        for html in ("<blockquote>"+CHOICE+"</blockquote>",
                     "<div style='display: none'>"+CHOICE+"</div>",
                     "<p>Dank.</p><div class='gmail_quote'>"+CHOICE+"</div>",
                     "<script>"+CHOICE+"</script>"):
            self.put(mail(html,html=True))
            self.assertFalse(self.scan())

    def test_no_automatic_or_forwarded(self):
        for header,value in (("Auto-Submitted","auto-replied"),("Precedence","bulk"),("List-Id","mail")):
            m=mail()
            m[header]=value
            self.put(m)
            self.assertEqual(self.scan(),[])
        for pre in ("FW: ","Fwd: ","Automatisch antwoord: "):
            self.put(mail(subject=pre+SUBJECT))
            self.assertFalse(self.scan())

    def test_large_attachment_not_a_source(self):
        m=mail(text="Bedankt.")
        m.add_attachment(CHOICE.encode()+b"X"*(6*1024**2),maintype="application",subtype="pdf",filename="test.pdf")
        f=self.put(m)
        self.assertFalse(self.scan())
        positive=mail()
        positive.add_attachment(b"X"*(6*1024**2),maintype="application",subtype="pdf",filename="test.pdf")
        f=self.put(positive)
        self.assertTrue(self.scan())
        with patch.object(w,"MAX_MESSAGE",f.stat().st_size-1):
            with self.assertRaises(ValueError):
                self.scan()
        unrelated=mail(sender="other@example.invalid",subject="Re: Anders")
        unrelated.add_attachment(CHOICE.encode(),maintype="text",subtype="plain",filename="test.txt")
        self.put(unrelated)
        with patch.object(w,"MAX_MESSAGE",1):
            self.assertFalse(self.scan())

    def waiting(self, **overrides):
        item = dict(projectId="test-project",verbalAgreementAt=self.item["createdAt"],
                    emails=[CUSTOMER],uniqueEmails=[CUSTOMER],
                    tokenHashes=[],address=self.item["address"])
        return {**item,**overrides}

    def replies(self, waiting=None, offers=None):
        data = {"items": offers or [], "waiting": waiting or [self.waiting()]}
        return w.scan(data,[self.root],NOW)["waitingSignals"]

    def test_waiting_separate_even_without_a_proposal(self):
        positive = "Wij willen graag starten met de verkoop."
        self.put(mail(positive))
        expected = [{"projectId":"test-project","receivedAt":"2026-12-12T04:00:00Z","kind":"reply"}]
        self.assertEqual(self.replies(),expected)
        self.put(mail("De documenten staan in de bijlage.",subject="Re: Teststraat 12 B"))
        self.assertEqual(self.replies([self.waiting(uniqueEmails=[])]),expected)
        self.put(mail("Graag starten op 14 januari 2027.",subject="Re: Teststraat 12 B"))
        self.assertEqual(self.replies([self.waiting(uniqueEmails=[])]),expected)
        self.put(mail("Wanneer kunnen we de fotograaf inplannen?",subject="Vervolg\t"))
        self.assertFalse(self.replies([self.waiting(uniqueEmails=[])]))
        self.put(mail("Teststraat 12b\nWanneer komt de fotograaf?",subject="Vervolg"))
        self.assertEqual(self.replies([self.waiting(uniqueEmails=[])]),expected)
        self.put(mail(positive,subject="Vervolg"))
        self.assertFalse(self.replies([self.waiting(uniqueEmails=[])]))
        self.assertFalse(self.replies([self.waiting(),self.waiting(projectId="another")]))
        self.assertFalse(self.replies(offers=[self.item]))
        self.assertEqual(self.replies(),expected)

    def test_waiting_date_and_latest_only(self):
        self.put(mail("Graag starten."))
        for dt in (SENT,SENT+timedelta(seconds=1)):
            self.assertFalse(self.replies([self.waiting(verbalAgreementAt=dt.isoformat())]))
        newer=SENT+timedelta(hours=1)
        self.put(mail("We willen starten.", date=newer),path="cur/extra:2,S",at=newer)
        self.assertEqual(self.replies(),[{"projectId":"test-project","kind":"reply",
                           "receivedAt":"2026-12-12T05:00:00Z"}])
        with self.assertRaises((ValueError,TypeError,AttributeError)):
            self.replies([self.waiting(verbalAgreementAt=None)])
        m=mail("Wij willen starten.")
        m["Received"]="by mx.example.invalid; "+format_datetime(NOW-timedelta(days=2))
        self.put(m)
        (self.root/"cur/extra:2,S").unlink()
        self.assertFalse(self.replies())

    def test_waiting_bare_text_needs_explicit_intent(self):
        for text in ("Wij willen nu graag starten.", "We kunnen beginnen!",
                     "Jullie mogen starten met de verkoop.", "Wat zijn de volgende stappen?",
                     "We zijn klaar voor de verkoop.", "Wij willen voorlopig niet verkopen."):
            with self.subTest(text=text):
                self.put(mail(text,subject="Vervolg"))
                self.assertEqual(self.replies()[0]["kind"],"reply")
        for text in ("OK", "Bedankt voor de reactie!", "Bel me morgen.", "Ja, akkoord!",
                     "Beste makelaar, bedankt!", "We gaan starten met een cursus.",
                     "Zie de bijlage.", "Dank!\n> Wij willen nu starten.",
                     "Mijn aankoopmakelaar zegt dat ik kan starten.",
                     "We willen graag starten met de verkoop van Laan 13.",
                     "We willen starten.\n> "+LINK, "We willen starten.\n> https://test.invalid/voorstel/a"):
            with self.subTest(text=text):
                self.put(mail(text,subject="Vervolg"))
                self.assertFalse(self.replies())

    def test_waiting_excludes_misdirected_auto_and_forwarded_email(self):
        start="We willen starten met de verkoop."
        for m in (mail(start,subject="FW: "+SUBJECT),mail(start,subject="Automatisch antwoord: "+SUBJECT),
                  mail(start,subject="Re: Verkoop Teststraat 12C"),
                  mail(start,subject="Re: Verkoop Tweedeweg 8"),
                  mail(start,subject="Re: Bezichtiging Teststraat 12 B"),
                  mail(start+" Dit is een vergissing."), mail("Verkeerd adres. "+start),
                  mail("Ik ben afwezig. "+start), mail("> "+start),
                  mail("<blockquote>"+start+"</blockquote>",html=True),
                  mail("Dank!\nVan: ander\n"+start), mail("Bedankt voor uw bericht.")):
            self.put(m)
            self.assertFalse(self.replies())
        m=mail(start)
        m["Auto-Submitted"]="auto-replied"
        self.put(m)
        self.assertFalse(self.replies())

    def test_waiting_link_context_and_sender_verification(self):
        items=[self.waiting(tokenHashes=["a"*64,self.item["tokenHash"]],uniqueEmails=[])]
        quote="\n> "+LINK
        start="Wij zijn akkoord met de opdracht."
        other="other@example.invalid"
        self.put(mail(start+quote,subject="Re: vervolg"))
        self.assertEqual(self.replies(items)[0]["kind"],"reply")
        self.put(mail(start+quote,sender=other))
        self.assertEqual(self.replies(items)[0]["kind"],"verify_sender")
        for m in (mail(start+quote,sender=other,subject="Re: vervolg"),
                  mail(start+quote,sender=other,subject=SUBJECT[4:]),
                  mail(start+quote,sender="info@devreemakelaardij.nl"),
                  mail(start+quote,subject="Re: Teststraat 12C"),
                  mail(start+quote.replace(TOKEN,"A"*43)),
                  mail(start,sender=other),mail(start+quote+quote.replace(TOKEN,"A"*43))):
            self.put(m)
            self.assertFalse(self.replies(items))

    def test_waiting_and_offers_independent(self):
        self.put(mail())
        other="other@example.invalid"
        self.put(mail("Wij willen starten met de verkoop.",subject="Re: Markt 8",sender=other),
                 path="cur/start:2,S")
        data={"items":[self.item],"waiting":[self.waiting(address="Markt 8",emails=[other])]}
        out=w.scan(data,[self.root],NOW)
        self.assertEqual([x["kind"] for x in out["signals"]],["other_broker"])
        self.assertEqual([x["kind"] for x in out["waitingSignals"]],["reply"])
        self.assertNotIn(CUSTOMER,json.dumps(out))
        self.assertNotIn(other,json.dumps(out))

    def test_fail_closed(self):
        self.put(mail())
        with patch.object(w,"MAX_FILES",0):
            with self.assertRaises(TimeoutError):
                self.scan()
        with patch.object(w,"MAX_HEADER",5):
            with self.assertRaises(ValueError):
                self.scan()
        with self.assertRaises(ValueError):
            self.scan([{**self.item,"tokenHash":"wrong"}])
        (self.root/"cur").rmdir()
        with self.assertRaises(FileNotFoundError):
            self.scan()
        (self.root/"cur").mkdir()
        (self.root/"cur/link").symlink_to(self.root/"new/brief")
        with self.assertRaises(ValueError):
            self.scan()


if __name__ == "__main__":
    unittest.main()
