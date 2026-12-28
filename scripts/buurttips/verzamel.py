"""Interne plaatsindex uit publiek getoonde kaartpunten. Geen login of dossier-URL."""
import datetime as dt
import hashlib
import itertools
import json
import re
import subprocess
import math
import time
import urllib.error
import urllib.request
from urllib.parse import quote
import xml.etree.ElementTree as ET
from pathlib import Path
from gebied import vind
from verhalen import analyse, opslaan

BASIS='https://move.nl/'
STEDEN=('spijkenisse oostvoorne hellevoetsluis hoogvliet pernis rozenburg brielle '
        'zuidland abbenbroek biert geervliet heenvliet hekelingen simonshaven nieuw-helvoet '
        'nieuwenhoorn oudenhoorn rockanje tinte vierpolders zwartewaal').split()
OBJECT=re.compile(r'https://move\.nl/makelaar/[a-zA-Z0-9._%~-]+/woning/([\w.,%~-]+)/(\d+)/?')
INDEX=re.compile(r'https://move\.nl/sitemap_object_page_\d+\.xml')
THEMA={
 'Spelen en sport':r'speel|spelen|sport|klimrek|zwem|fitness|tennis|voetbal|padel|glijbaan|schommel|trapveld|kabelbaan',
 'Hond':r'hond|losloop|uitlaat|uitren',
 'Onderwijs':r'school|opvang|peuter|onderwijs|bso\b',
 'Zorg':r'arts|apotheek|medisch|zorg|fysio|ziekenhuis|apoteek',
 'Reizen':r'metro|bushalte|station|openbaar vervoer|pont|buslijn|veerboot|parkeren|snelweg|uitvalsweg',
 'Eten en drinken':r'restaurant|koffie|terras|eetcaf|café|horeca|lunch|pizzeria|afhaal|wok|ijs[sj]|snack|brasserie|patat|strandtent',
 'Winkels':r'winkel|jumbo|albert heijn|supermarkt|boodschappen|bakker|slager|lidl|aldi|markt\b',
 'Buiten':r'park|strand|bos|meer\b|water|vijver|plas\b|duin|wandel|lopen|fiets|singel|natuur|dijk|haven|visplek|polder|groen',
 'Buurtleven':r'buren|barbecue|bbq|buurtfeest|buurthuis|wijkcentrum|kerk|theater|museum|biblio|evenement|dorpshuis'}
SIGNALEN={
 'ijsvogel genoemd':r'\bijsvogels?\b','ree genoemd':r'\bree(?:ën|tje)?\b','zeehond genoemd':r'\bzeehond',
 'vossen genoemd':r'\bvos(?:sen)?\b','uil genoemd':r'\b(?:kerk|bos|steen)?uil(?:en)?\b',
 'ooievaar genoemd':r'\booievaar','vleermuis genoemd':r'\bvleermui','vogels':'vogelspot|vogelkijk',
 'zonsondergang':'zonsondergang|ondergaande zon','zonsopkomst':'zonsopkomst|opkomende zon',
 'sterrenwacht':'sterrenwacht','molen':r'\bmolen\b','bunker':r'\bbunker','vesting':'vesting',
 'veerdienst':'veerdienst|pontje','historie':'historisch|geschiedenis|monument','schaatsen':'schaats',
 'pluktuin':'pluktuin','uitkijktoren':'uitkijktoren','festival':'festival','rommelmarkt':'rommelmarkt',
 'wandelen':'wandel|ommetje|rondje|looproute','avondwandeling':'avond.{0,12}wandel',
 'voetpad':'voetpad|wandelpad','langs de singel':'singel','fietsen':'fiets','hardlopen':'joggen|hardlop',
 'visvijver':'visvijver','bever genoemd':'bever\\b','picknick':'picknick','uitzicht':'uitzicht',
 'strand':'strand','hond':'hond|uitlaat','loslopen controleren':'losloop|los lopen|losloopgebied',
 'omheining controleren':'omheind|omheining','buiten spelen':'speeltuin|speelplaats|speelplek|buiten spelen',
 'kabelbaan':'kabelbaan|tokkelbaan','klimrek':'klimrek','glijbaan':'glijbaan','schommel':'schommel',
 'zwemmen':'zwem','tennis':'tennis','voetbal':'voetbal|trapveld','kinderopvang':'opvang',
 'basisschool':'basisschool','huisarts':'huisarts','apotheek':'apotheek','fysiotherapie':'fysio',
 'prikpost':'prikpost','winkels':'winkel','boodschappen':'boodschap|supermarkt','afhalen':'afhaal|afhalen',
 'terras':'terras','koffie':'koffie','muziek':'muziek','buurtbarbecue':'bbq|barbecue',
 'buurtfeest':'buurtfeest|straatfeest','jaarlijks genoemd':'jaarlijks','burencontact':'buren|borrel',
 'metro':'metro','bus':'buslijn|bushalte|bussen','loopafstand genoemd':'loop ?afstand|lopend|te voet'}
PRIVE=re.compile(r'https?[:/]|www\.|@|\d{4}|\b(ik|mijn|ons|onze|thuis|wij|mama|opa|oma|familie|woonhuis|woonadres|buurman|buurvrouw|ouders|vrienden|eigen huis|achtertuin|voordeur|woning|buren van|huis van|verkoop|telefoon|adres)\b|(?:straat|weg|laan|plein|kade|dijk|veen|singel|hof|pad)\s*\d',re.I)
def afleiden(p,grenzen):
    nr=str(p.get('id',''))
    if not re.fullmatch(r'\d{1,20}',nr): raise ValueError('Pin zonder nummer')
    x,y=float(p['longitude']),float(p['latitude'])
    if not (math.isfinite(x) and math.isfinite(y) and 3<x<8 and 50<y<54): raise ValueError('Ongeldige positie')
    gebied=vind(grenzen,x,y)
    if not gebied: return None
    titel=' '.join(str(p.get('title') or '').split())
    tekst=(titel+' '+str(p.get('description') or '')[:3000]).lower()
    thema=next((k for k,v in THEMA.items() if re.search(v,titel.lower())),None)
    thema=thema or next((k for k,v in THEMA.items() if re.search(v,tekst)),'Overig')
    details=' · '.join(k for k,v in SIGNALEN.items() if re.search(v,tekst))[:600]
    # Nooit vrije beschrijvingen of een herleidbare woningkoppeling bewaren.
    if not titel or len(titel)>85 or PRIVE.search(titel) or re.search(r'[<>{}]|\b\d+\s*[a-z]?$',titel,re.I):
        titel=thema
        x,y=round(x,2),round(y,2)
    if re.search(r'\b(meneer|mevrouw|dhr|mw|tante|oom|vriendin|opa|oma|thuisadres|mijn huis|ons huis|woon hier|hier wonen|hier woon)\b',tekst) or re.search(r'(?:\d[ -]?){7,}|@|https?://',tekst):
        titel=thema
        x,y=round(x,2),round(y,2)
    if thema=='Buurtleven' and re.search('buren|barbecue|bbq|buurtfeest',tekst):
        titel='Buurtactiviteit'
        x,y=round(x,2),round(y,2)
    if thema=='Overig' and not details:
        if PRIVE.search(tekst) or len(titel.split())<2: titel='Plek in de buurt'
        x,y=round(x,3),round(y,3)
    return (hashlib.sha256(('move-kaart:'+nr).encode()).hexdigest(), *gebied,titel,thema,details,round(y,4),round(x,4))

def pins(html,fouten=None):
    # Lees uitsluitend de publiek meegeleverde Pin-elementen van de kaart, nooit scripts uitvoeren.
    if 'verkoper-vertelt-widget' not in html and 'Verkopers vertellen' not in html:
        if 'Toon alle kenmerken' in html and 'Move.nl' in html and r'\"__typename\":\"Pin\"' not in html: return []
        raise ValueError('Onbekende paginavorm')
    gevonden={}
    for m in re.finditer(r'\{\\"__typename\\":\\"Pin\\"',html):
        deel=html[m.start():m.start()+24000]
        # Een JSON-stringlaag rond de getoonde gegevens.
        for eind in re.finditer(r'\}(?=,|\])',deel):
            try:
                obj=json.loads(json.loads('"'+deel[:eind.end()]+'"'))
            except ValueError:
                continue
            if obj.get('id') is not None:
                gevonden[str(obj['id'])]=obj
                break
        else:
            if fouten is None: raise ValueError('Onleesbaar kaartpunt')
            fouten.append(1)
    if not gevonden and r'\"pins\":[]' not in html and r'\"pins\":null' not in html:
        raise ValueError('Ontbrekende kaartgegevens')
    return list(gevonden.values())

class GeenRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
class Ophalen:
    def __init__(self):
        self.open=urllib.request.build_opener(GeenRedirect()).open
        self.vanaf=0
        self.pauze=3.25
    def lees(self,url):
        if not (url in (BASIS+'robots.txt',BASIS+'sitemap_index.xml') or INDEX.fullmatch(url) or OBJECT.fullmatch(url)):
            raise ValueError('Geen openbare presentatie')
        time.sleep(max(0,self.vanaf-time.monotonic()))
        self.vanaf=time.monotonic()+self.pauze
        req=urllib.request.Request(quote(url,safe=':/,%~'),headers={'User-Agent':'DeVreeBuurtindex/1.0 (+https://www.devreemakelaardij.nl/)'})
        with self.open(req,timeout=22) as f:
            data=f.read(12_000_001)
            if len(data)>12_000_000: raise ValueError('Te groot')
            return data.decode('utf-8')
    def overzicht(self):
        regels=self.lees(BASIS+'robots.txt').splitlines()
        if set(r.strip() for r in regels if r.strip())!=set(['User-Agent: *','Allow: /$','Allow: /makelaar/','Allow: /privacy$','Allow: /verkoopmethoden$','Allow: /zoek-makelaar*','Allow: /sitemap*.xml','Disallow: /','Crawl-delay: 3','Sitemap: https://move.nl/sitemap_index.xml']):
            raise ValueError('Controleer gewijzigde robotsregels')
        def lijst(url):
            return [x.text.strip() for x in ET.fromstring(self.lees(url)).findall('.//{*}loc') if x.text]
        kantoren={p:{} for p in STEDEN}
        for pagina in lijst(BASIS+'sitemap_index.xml'):
            if not INDEX.fullmatch(pagina): continue
            for url in lijst(pagina):
                m=OBJECT.fullmatch(url)
                if not m: continue
                plaats=next((s for s in STEDEN if m[1].startswith((s+'-','rotterdam-'+s+'-'))),None)
                if plaats: kantoren[plaats][m[2]]=url
        if sum(map(len,kantoren.values()))<50: raise ValueError('Te weinig objecten')
        return kantoren

def sql(s):
    if isinstance(s,float): return str(s)
    return "CONVERT(X'"+s.encode().hex()+"' USING utf8mb4)"
def schrijf(queries):
    subprocess.run(['mariadb','--no-defaults','--protocol=socket','--database=DeVreeMakelaardij_platform','--default-character-set=utf8mb4'],
        input=('START TRANSACTION;\n'+';\n'.join(queries)+';\nCOMMIT;').encode(),check=True,stderr=subprocess.DEVNULL)
def bewaar(status,tips,verhalen=()):
    q=[]
    if tips:
        q.append('INSERT INTO buurt_tip(id,plaats,wijk,buurt,titel,thema,details,lat,lon,gezien,eerste) VALUES '+
          ','.join('('+','.join(map(sql,t))+',UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))' for t in tips)+
          ' ON DUPLICATE KEY UPDATE '+','.join(k+'=VALUES('+k+')' for k in 'plaats wijk buurt titel thema details lat lon gezien'.split()))
    if verhalen: q.append(opslaan(verhalen,sql))
    q.append("INSERT INTO buurt_scan VALUES ('move',"+sql(json.dumps(status))+",UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE stand=VALUES(stand),bijgewerkt=VALUES(bijgewerkt)")
    schrijf(q)
def main():
    grenzen=json.loads(Path(__file__).with_name('grenzen.json').read_text())
    client=Ophalen()
    start=dt.datetime.now(dt.timezone.utc).isoformat()
    try:
        locaties=client.overzicht()
    except Exception as exc:
        bewaar({'status':'Index niet beschikbaar','start':start,'plaatsen':{},'uniek':0,'buiten':0},[])
        print('Index onderbroken',type(exc).__name__,flush=True)
        raise SystemExit(2) from None
    stats={p:{'totaal':len(urls),'gelezen':0,'fout':0,'metTips':0} for p,urls in locaties.items() if urls}
    status={'status':'Bezig','start':start,'onleesbaar':0,'plaatsen':stats,'uniek':0,'buiten':0}
    gezien=set()
    buiten=set()
    fouten=0
    bewaar(status,[])
    for rij in itertools.zip_longest(*(urls.values() for urls in locaties.values())):
        for plaats,url in zip(locaties,rij):
            if not url: continue
            s=stats[plaats]
            nieuw=[]
            verhalen=[]
            try:
                onleesbaar=[]
                items=pins(client.lees(url),onleesbaar)
                for p in items:
                    try:
                        nummer,t=str(p['id']),afleiden(p,grenzen)
                    except (KeyError,ValueError,TypeError,OverflowError):
                        onleesbaar.append(1)
                        continue
                    if t is None: buiten.add(nummer)
                    elif t[0] not in gezien:
                        verhalen.append(analyse(t[0],p,t[1:4]))
                        nieuw.append(t)
                        gezien.add(t[0])
                status['onleesbaar']+=len(onleesbaar)
                s['gelezen']+=1
                s['metTips']+=int(bool(items))
                fouten=0
            except (ValueError,TypeError,KeyError,OSError) as exc:
                s['fout']+=1
                fouten+=1
                print(plaats,type(exc).__name__,getattr(exc,'code',''),flush=True)
                if getattr(exc,'code',0) in (401,403,429) or fouten>=5:
                    status['status']='Onderbroken'
                    bewaar(status,[])
                    raise SystemExit(2)
            status.update(uniek=len(gezien),buiten=len(buiten))
            bewaar(status,nieuw,verhalen)
    status['status']='Deels gelezen' if status['onleesbaar'] or any(s['fout'] for s in stats.values()) else 'Voltooid'
    bewaar(status,[])
    print(status['status'],len(gezien),flush=True)

if __name__=='__main__': main()
