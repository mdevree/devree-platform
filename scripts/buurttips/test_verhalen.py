import unittest
from verhalen import analyse, beoordeel, revisie, opslaan
from verzamel import sql


class Verhalen(unittest.TestCase):
    def test_selectie(self):
        for titel, omschrijving, verwacht in [
            ('Supermarkt', 'Gezellig en dichtbij', 'Achtergrond'),
            ('Winkel Beverveen', 'Geen bever gezien!', 'Achtergrond'),
            ('Park', 'De bever zwemt langs het pad', 'Verhaal'),
            ('Speelstraat','Deze speelstraat is niet autovrij','Verkennen'),
            ('Straat','Geen jaarlijkse barbecue meer','Verkennen'),
            ('Bus','Beide richtingen hebben verschillende bestemmingen','Verkennen'),
            ('School', '', 'Achtergrond'),
            ('Kerk', 'Even wennen als de klok luidt', 'Verhaal'),
            ('Bushalte', 'Beide richtingen gaan naar hetzelfde station', 'Verhaal'),
            ('Buurt', 'Met het EK is de hele straat versierd', 'Verhaal'),
            ('Spelen', 'Een autovrije speelstraat', 'Verhaal'),
            ('Pad', 'Doodlopend behalve voor voetgangers', 'Verhaal'),
            ('Muur', 'Hier stond ooit een schuur', 'Verkennen'),
            ('Met buren', 'Wij regelen elk jaar een straatfeest', 'Verhaal'),
            ('Plein', ' '.join(['hoi']*2000)+' de contouren van huizen', 'Verhaal'),
        ]:
            with self.subTest(titel=titel):
                keuze=beoordeel(dict(title=titel,description=omschrijving))
                self.assertEqual(keuze[0], verwacht)
                self.assertEqual(bool(keuze[2] and keuze[4]), verwacht!='Achtergrond')

    def test_privacy_en_revisie(self):
        pin=dict(title='Privénaam',description='Buurtfeest ieder jaar. Mail geheim@example.org')
        rij=analyse('a'*64,pin)
        self.assertNotIn('Privénaam', str(rij))
        self.assertNotIn('geheim', str(rij))
        self.assertEqual(rij[2],'1')
        self.assertNotEqual(rij[1],analyse('a'*64,pin,('Stad','Wijk','Buurt'))[1])
        self.assertNotEqual(revisie(pin),revisie(dict(pin,description='gewijzigd')))
        self.assertEqual(revisie(pin),revisie(dict(pin,id=2)))
        self.assertEqual(analyse('b'*64,dict(description=None))[2],'0')
        query=opslaan([rij],sql)
        self.assertNotIn('buurt_redactie',query)
        self.assertNotIn('geheim',query)
