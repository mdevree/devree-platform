import unittest,json
from verzamel import pins, afleiden,OBJECT,sql
from gebied import vind
gebied=[([4,51,5,52],'Stad','Wijk','Buurt',[[[4,51],[5,51],[5,52],[4,52],[4,51]],[[4.8,51.8],[5,51.8],[5,52],[4.8,52],[4.8,51.8]]])]
tip=dict(__typename='Pin',id='34',latitude=51.81234,longitude=4.1234,title='Pad',description='bever en ijsvogel gezien }, "zicht"')
def voorbeeld(items):
    return 'Verkopers vertellen '+json.dumps(json.dumps(items,separators=(',',':')))
class Proef(unittest.TestCase):
    def test_json(self):
        self.assertEqual(pins(voorbeeld([tip,tip])),[tip])
        self.assertEqual(pins(voorbeeld([tip,dict(tip,id=123)]))[1]['id'],123)
        with self.assertRaises(ValueError): pins('onbekende pagina')
    def test_prive(self):
        rij=afleiden(dict(tip,title='Mijn woning 123',description='speeltuin'),gebied)
        self.assertNotIn('Mijn',str(rij))
        self.assertEqual(rij[-2:],(51.81,4.12))
        rij=afleiden(tip,gebied)
        self.assertNotIn('zicht',str(rij))
        self.assertIn('bever genoemd',rij[6])
        self.assertIn('ijsvogel genoemd',rij[6])
        self.assertEqual(afleiden(dict(tip,title='Brug'),gebied)[0],rij[0])
    def test_grens(self):
        self.assertFalse(vind(gebied,4.85,51.9))
        self.assertFalse(vind(gebied,3.8,51.9))
        self.assertEqual(vind(gebied,4.3,51.2)[0],'Stad')
    def test_urls(self):
        self.assertTrue(OBJECT.fullmatch('https://move.nl/makelaar/test/woning/brielle-straät-2,-a/1'))
        self.assertFalse(OBJECT.fullmatch('https://move.nl/bezichtigings-dossier/x/woning'))
        self.assertNotIn('DROP',sql("' DROP TABLE"))
