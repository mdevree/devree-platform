"""CBS wijk- en buurtindeling. Alleen openbare geometrie uit PDOK, geen adresopvraging."""
import json
import urllib.request
from pathlib import Path

def gebied(code):
    return code.startswith(('WK1930','WK1992')) or code in ('WK059913','WK059916','WK059927')

def haal(laag):
    url='https://api.pdok.nl/cbs/wijken-en-buurten-2025/ogc/v1/collections/'+laag+'/items?f=json&limit=1000&bbox=3.95,51.74,4.49,51.99'
    with urllib.request.urlopen(url,timeout=100) as f:
        data=json.load(f)
    if any(link['rel']=='next' for link in data['links']):
        raise ValueError('Onvolledige PDOK-set')
    return [x for x in data['features'] if gebied(x['properties']['wijkcode'])]

def bouw():
    namen={x['properties']['wijkcode']:x['properties']['wijknaam'] for x in haal('wijken')}
    gebieden=[]
    for f in haal('buurten'):
        p=f['properties']
        w=p['wijkcode']
        wijk=namen[w]
        buurt=p['buurtnaam']
        if w=='WK193099' or w=='WK199299': continue
        plaats=wijk
        if w.startswith('WK1930') and int(w[-2:])<25: plaats='Spijkenisse'
        if w.startswith('WK1992') and int(w[-2:])<10: plaats='Hellevoetsluis'
        if 'tinte' in buurt.lower(): plaats='Tinte'
        if 'biert' == buurt.lower(): plaats='Biert'
        if 'recreatiestrook' in wijk.lower(): plaats='Voorne aan Zee'
        g=f['geometry']
        for poly in (g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]):
            xs,ys=zip(*poly[0])
            gebieden.append([[min(xs),min(ys),max(xs),max(ys)],plaats,wijk,buurt,poly])
    if len(gebieden)<100 or not {'Oostvoorne','Hoogvliet','Pernis','Rozenburg','Spijkenisse'}<={g[1] for g in gebieden}:
        raise ValueError('Gebied onvolledig')
    return gebieden

def binnen(x,y,ring):
    inside=False
    a,b=ring[-1][:2]
    for c,d in ring:
        if (b>y)!=(d>y) and x<(a-c)*(y-d)/(b-d)+c: inside=not inside
        a,b=c,d
    return inside

def vind(gebieden,x,y):
    for (l,b,r,t),plaats,wijk,buurt,poly in gebieden:
        if l<=x<=r and b<=y<=t and binnen(x,y,poly[0]) and not any(binnen(x,y,ring) for ring in poly[1:]):
            return plaats,wijk,buurt
    return None

if __name__=='__main__':
    data=bouw()
    print(len(data),vind(data,4.34136262,51.82963722))
    Path('grenzen.json').write_text(json.dumps(data,separators=(',',':')))
