from email.message import EmailMessage
import unittest
from unittest.mock import patch
import inbox,editor

class MoveTests(unittest.TestCase):
    def mail(self):
        m=EmailMessage()
        m['From']='no-reply@move.nl'
        m['Received']='from smtp-relay-mailings.realworks.nl ([31.134.205.102]) by server2.devreewebdevelopment.nl with esmtps (TLS1.3) (envelope-from <no-reply@move.nl>) id test-id for info@devreemakelaardij.nl; Mon, 28 Dec 2026 19:13:17 +0100'
        m['Subject']='Kopie bezichtigingsaanvraag Voorbeeld 14 a te Den Haag bij Kantoor [Z101111-25639243]'
        m.set_content('Gegevens klant E-mail: test@example.org Voorkeursmomenten woensdag 6 januari 2027 om 15:00 maandag 4 januari 2027 om 11:00 (door op het voorkeursmoment)')
        return m
    def answer(self,text):
        m=EmailMessage()
        m['From']=inbox.OFFICE
        m['In-Reply-To']='<move-'+'a'*48+'@devreemakelaardij.nl>'
        m.set_content(text)
        return m
    def test_minimal(self):
        row=inbox.parse(self.mail())
        self.assertEqual(row['moments'],['2027-01-04T11:00','2027-01-06T15:00'])
        self.assertEqual(row['address'],'Voorbeeld 14 a')
        self.assertNotIn('text',row)
    def test_bad_header(self):
        m=self.mail()
        m.replace_header('Received','from example.org')
        with self.assertRaises(ValueError):inbox.parse(m)
    def test_incomplete(self):
        m=self.mail()
        m.set_content('Gegevens klant E-mail: test@example.org Voorkeursmomenten woensdag 6 januari 2027 om 15:00 en nader te bepalen')
        self.assertEqual(inbox.parse(m)['moments'],[])
    def test_untrusted(self):
        self.assertIsNone(inbox.reply(self.answer('akkoord')))
    def test_ambiguity(self):
        replies=[]
        for text in ['akkoord\n--\nmaar nog niet versturen','akkoord\n> niet doen','akkoord maar inkorten','akkoord\n\nVan: iemand\nvoorwaarden']:
            data=inbox.reply(self.answer(text),lambda *_:True)
            self.assertNotEqual(data['feedback'],'akkoord')
            replies.append(data)
        yes=inbox.reply(self.answer('akkoord'),lambda *_:True)
        self.assertEqual(yes['feedback'],'akkoord')
        self.assertNotEqual(inbox.coalesce([yes,*replies,yes])[0]['feedback'],'akkoord')
        self.assertEqual(inbox.coalesce([yes,yes]),[yes])
    def test_quoted(self):
        text='akkoord\n\n> Ter beoordeling · Move · versie 1\n> https://kantoor.devreemakelaardij.nl/opvolging/move#demo'
        self.assertEqual(inbox.reply(self.answer(text),lambda *_:True)['feedback'],'akkoord')
    def test_whatsapp_route(self):
        text='akkoord\n\n> Ter beoordeling · WhatsApp · versie 3\n> https://kantoor.devreemakelaardij.nl/opvolging/move#demo'
        self.assertEqual(inbox.reply(self.answer(text),lambda *_:True)['feedback'],'akkoord')
        prompts=[]
        def ask(prompt):
            prompts.append(prompt)
            return dict(decision='nakijken',subject='',body='',reason='controle')
        editor.prepare(dict(id='x',version=2,info={'kanaal':'whatsapp'},feedback='korter',vorigeVersie='test'),ask)
        self.assertTrue(prompts[0].startswith(editor.VIEWING))
    def test_quiet_only_for_clean_move(self):
        job=dict(id='a',version=4,info={},feedback=None,vorigeVersie=None)
        def answer(**patch):
            return lambda _:dict(dict(decision='geen_aanleiding',subject='',body='',reason='Vraag opgelost.'),**patch)
        self.assertEqual(editor.prepare(job,answer())['decision'],'geen_aanleiding')
        for change in (dict(feedback='even aanpassen'),dict(vorigeVersie='versie'),dict(info={'openstaand':['afspraak']})):
            self.assertEqual(editor.prepare({**job,**change},answer())['decision'],'nakijken')
        with self.assertRaises(ValueError):editor.prepare({**job,'info':{'kanaal':'whatsapp'}},answer())
        with self.assertRaises(ValueError):editor.prepare(job,answer(body='toch sturen'))
    def test_no_escalation(self):
        job=dict(id='a',version=4,info={},feedback=None,vorigeVersie=None)
        result=editor.prepare(job,lambda _:dict(action='send',version=1,id='b',decision='concept',reason='ok',subject='test',body='voorbeeld'))
        self.assertEqual((result['action'],result['id'],result['version']),('draft','a',4))
    def test_exim_origin(self):
        m=self.answer('akkoord')
        m['Received']='from host by server2.devreewebdevelopment.nl with esmtpsa (TLS1.3) id 1abcde-00abcd-Ab for info@devreemakelaardij.nl; Mon, 28 Dec 2026 19:13:17 +0100'
        with patch.object(inbox.Path,'exists',return_value=True),patch.object(inbox.Path,'open',unittest.mock.mock_open(read_data='date 1abcde-00abcd-Ab <= info@devreemakelaardij.nl P=esmtpsa A=dovecot_plain:info@devreemakelaardij.nl S=100\n')):
            self.assertTrue(inbox.verified(m,inbox.OFFICE))
            self.assertFalse(inbox.verified(m,'melvin@devreemakelaardij.nl'))
