"""Interne voorselectie. Lees de hele toelichting, bewaar alleen eigen vaste zinnen."""
import hashlib
import json
import re
import unicodedata

VERSIE = 'Regels 1'
UITGEDIEPT = 'Redactieronde 1'


def revisie(p):
    data = json.dumps([p.get('title'), p.get('description')], ensure_ascii=False)
    return hashlib.sha256(data.encode()).hexdigest()[:16]


def achtergrond(tekst):
    reden = ('De toelichting geeft geen duidelijk aanknopingspunt voor een eigen verhaal.'
             if tekst else 'Alleen een titel. Voorlopig bruikbaar als locatie bij een ander verhaal.')
    return ('Achtergrond', '', '', reden, '', '')


def beoordeel(p):
    omschrijving = str(p.get('description') or '').strip()
    tekst = ' '.join((str(p.get('title') or '')+' '+omschrijving).lower().split())
    tekst = ''.join(c for c in unicodedata.normalize('NFD', tekst) if not unicodedata.combining(c))

    def heeft(patroon):
        return bool(re.search(patroon, tekst))

    def idee(rubriek, vraag, aanleiding, controle, sterk=False):
        if heeft(r'\b(niet|geen|nooit|nergens|vroeger wel|niet meer|helaas|gestopt|afgeschaft|verschillende bestemmingen|andere bestemming|tegenovergestelde|elk een andere|gesloten)\b'):
            return ('Verkennen', rubriek, 'Wat klopt er nog van deze aanwijzing?',
                    'De tekst bevat een mogelijk voorbehoud of een ontkenning.',
                    'Controleer eerst ter plekke of het genoemde onderwerp nog speelt. Gebruik het niet als vaststaand feit.', '')
        return ('Verhaal' if sterk else 'Verkennen', rubriek, vraag, aanleiding, controle, '')

    feest = heeft(r'\b(kerst\w*|koningsdag|halloween|sinterklaas|ek|wk|oranje|carnaval)\b')
    buurt = heeft(r'buur[tm]|buren|straat|wijk|dorp|bewoner|met elkaar|met z.n allen')
    herhaald = heeft(r'jaarlijks|elke? jaar|ieder jaar|al jaren|sinds|traditie|van oudsher|iedere? zomer|elke zomer')
    if feest and heeft('versier|lichtjes|vlaggetjes|straatfeest|oranjegekte|verlicht|opgetuigd'):
        momenten = [naam for patroon,naam in [(r'kerst','kerst'),(r'\b[ew]k\b','een sporttoernooi'),
                    ('halloween','Halloween'),('koningsdag','Koningsdag')] if heeft(patroon)]
        return idee('Buurttraditie', 'Wie hangt hier de eerste versiering op?',
                    'Een tip noemt versiering rond '+(' en '.join(momenten) or 'een feestdag')+'.',
                    'Vraag de organisatoren hoe het begon. Zoek met toestemming beelden van dezelfde plek op een gewone dag en tijdens het feest.', buurt or herhaald)
    if heeft(r'barbecue|bbq|straatfeest|buurtfeest|buurtborrel|rommelmarkt|straatdiner|buurtontbijt|straatspeeldag|lampionnen|optocht|buurtfestival') and (buurt or herhaald):
        activiteit = 'een barbecue' if heeft('barbecue|bbq') else 'een gezamenlijke activiteit'
        return idee('Buurttraditie', 'Hoe schuif je als nieuwe bewoner voor het eerst aan?',
                    'Een tip noemt '+activiteit+(' die terug lijkt te keren.' if herhaald else ' in de buurt.'),
                    'Controleer of dit nog bestaat. Vraag twee deelnemers hoe de eerste editie verliep en wat er sindsdien veranderde.', herhaald and buurt)
    dieren = [naam for patroon,naam in [
        (r'bevers?', 'bever'),(r'ijsvogels?', 'ijsvogel'),(r'zeehond(?:en)?', 'zeehond'),
        (r'vossen|vos', 'vos'),(r'ree|reeen|reetje', 'ree'),(r'ooievaars?', 'ooievaar'),
        (r'vleermuis|vleermuizen','vleermuis'),(r'(?:bos|kerk|steen)?uil(?:en)?','uil'),
        (r'otters?','otter'),(r'bruinvissen|bruinvis','bruinvis'),(r'zeearend','zeearend'),
        (r'flamingo.s|flamingo','flamingo'),(r'lepelaars?','lepelaar'),(r'damhert(?:en)?','damhert')
    ] if heeft(r'\b(?:'+patroon+r')\b')]
    if dieren and not heeft(r'\b(?:geen|nooit|niet|nergens|zonder)\b'):
        gezien = heeft(r'gespot|gezien|tegengekome|kom.{0,15}tegen|waargenom|sporen|nestelt|zwemt|vliegt|spotten|regelmatig|loopt hier')
        return idee('Natuur', 'Wat verraadt de aanwezigheid van een '+dieren[0]+'?',
                    'De tip noemt een '+dieren[0]+'. Een lokale waarneming is nog onbevestigd.',
                    'Laat een lokale natuurkenner de melding en sporen beoordelen. Film de wandeling en houd verblijfplaatsen en exacte vindplaatsen buiten beeld.', gezien and bool(omschrijving))
    if heeft('klok|carillon|kerkbel') and heeft('luid|slag|slaat|horen|klink|geluid'):
        return idee('Dorpsgeluid', 'Welk geluid zou je het eerst missen als je hier wegging?',
                    'Een klok of carillon valt een bewoner op. Er is mogelijk een verschil tussen wennen en waarderen.',
                    'Neem op twee momenten omgevingsgeluid op. Vraag een nieuwkomer en iemand die hier al lang woont wat zij nog bewust horen.', heeft('wennen|mis|sinds|vroeger'))
    if heeft('voetprint|contour|fundering|restant|overblijfsel|sporen van') and heeft('huis|huizen|gebouw|woningen|kasteel|muur|kerk'):
        return idee('Geschiedenis', 'Kun je hier nog zien waar vroeger gebouwd werd?',
                    'De beschrijving noemt een mogelijk zichtbaar spoor van bebouwing.',
                    'Controleer de vorm op locatie met een historische plattegrond. Laat een kenner aanwijzen wat er stond.', True)
    if heeft('speelstraat|speelstrook|speelveld|speelplek') and heeft('autovrij|zonder verkeer|geen auto|verkeersvrij'):
        return idee('Straatinrichting', 'Hoe ver kun je hier spelen voor je een rijbaan tegenkomt?',
                    'Er wordt een speelplek met weinig of geen autoverkeer genoemd.',
                    'Loop de route met een afstandsmeter. Controleer uitritten en fietspaden. Film zonder herkenbare kinderen.', True)
    if heeft('geitjes|geiten|schapen|hooglanders|grazers') and heeft('metro|station|centrum|winkelplein'):
        return idee('Natuur', 'Wat staat hier vlak naast de drukte te grazen?',
                    'De beschrijving combineert dieren met een stedelijke plek.',
                    'Controleer zichtlijn en seizoen. Probeer beide werelden in één camerabeweging te laten zien.', True)
    if heeft('gemaal|waterval|watertrap|sluizen|stuw|boezem') or (heeft('water') and heeft('stroomt|trapje|trappetje|opborrel')):
        return idee('Water', 'Waar komt dit water vandaan en waar gaat het naartoe?',
                    'Er zit mogelijk een zichtbaar detail in de waterloop.',
                    'Volg het water vanaf een openbaar pad. Laat de stroomrichting en functie bevestigen door de beheerder.')
    if heeft(r'historisch|vroeger|ooit|destijds|van oudsher|oorspronkelijk|voorheen|hier stond|vergeten|verdwenen|afgebroken|aangelegd|gebouwd in|nooit gekomen|dijkdoorbraak|watersnood|oorlog|bunker|ruine|monument|droogdok|vesting|fort\b|\b(?:1[5-9]\d\d)\b'):
        return idee('Geschiedenis', 'Wat stond hier vroeger en welk spoor zie je vandaag nog?',
                    'De tip geeft aanleiding om de geschiedenis van deze plek uit te zoeken.',
                    'Zoek een gedateerde kaart of archieffoto en film vanaf hetzelfde punt. Vraag een lokale kenner de verandering te verklaren.')
    if heeft('beide richtingen|allebei de kanten|twee kanten|beide kanten') and heeft(r'bus|metro|halte'):
        return idee('Proef op locatie', 'Kun je hier aan beide kanten van de weg instappen voor dezelfde bestemming?',
                    'Een ov-tip noemt beide richtingen. Dat is met twee reizigers goed te toetsen.',
                    'Check eerst lijn en halte bij de vervoerder. Start tegelijk en vergelijk de eindhaltes, wachttijd en ritduur.', True)
    if heeft('doodlopend|loopt dood|afgesloten') and heeft('fietser|fietsen|voetganger|wandelaar|te voet|lopend verder'):
        return idee('Verborgen route', 'Voor wie loopt deze weg eigenlijk dood?',
                    'De tekst wijst op een verschil tussen autorijden en lopen of fietsen.',
                    'Film het bord en volg de toegestane openbare route. Controleer waar verschillende weggebruikers uitkomen.', True)
    if heeft(r'verstopt|verborgen|geheim|binnendoor|sluiproute|achterom|doorsteek|bruggetje|steegje|paadje|dwars door|afsnijden|ook via|kortere route'):
        return idee('Verborgen route', 'Welke afslag zou je zonder buurtbewoner missen?',
                    'De tip noemt een mogelijk onverwachte doorgang of plek.',
                    'Controleer de openbare toegang. Loop vanaf hetzelfde startpunt de gewone route en de omweg of afkorting. Meet beide tijden.')
    if heeft(r'watertaxi|pontje|veerboot|veerpont|waterbus'):
        return idee('Proef op locatie', 'Wat win je als je over het water reist?',
                    'Een verbinding over water biedt een vergelijking met een route over land.',
                    'Controleer vaartijden, reserveren en kosten. Ga tegelijk van hetzelfde vertrekpunt naar dezelfde bestemming.')
    if heeft(r'samen met|met de buren|wijkbewoners|vrijwilligers|buurtbewoners|bewonersinitiatief|zelf aangelegd|door bewoners|bekend gezicht|dorpsfiguur|iedereen kent|iedereen helpt|zelf gebouwd|zelf gemaakt|samen onderhouden|door de buurt') and heeft(r'onderhoud|gebouwd|gemaakt|organis|zorg|help|beheer|aangeleg|gestart|begonnen|kent|vrijwillig|initiatief|opgezet|geplant'):
        return idee('Mensen', 'Wie houdt dit bijzondere stukje buurt draaiende?',
                    'De bijdrage wijst op een mogelijk lokaal initiatief of een bekende rol in de buurt.',
                    'Verifieer de rol bij de organisatie. Vraag instemming en film één concrete handeling die het verschil maakt.')
    if heeft(r'zonsondergang|ondergaande zon|zonsopkomst|sterrenwacht|uitkijkto|schaatsen|getijde|eb en vloed|bij hoogwater|lichtgevend|pluktuin'):
        return idee('Bijzonder moment', 'Wanneer zie je hier iets wat je overdag gemakkelijk mist?',
                    'De plek of het genoemde natuurverschijnsel kan een bijzonder beeld opleveren.',
                    'Verken het uitzicht en de omstandigheden op twee tijdstippen. Controleer vooraf of de plek toegankelijk is.')
    if heeft(r'\b(ik|wij|mijn|ons|we)\b') and heeft(r'herinner|als kind|voor het eerst|opgegroeid|ontmoet|onvergetelijk|nooit gedacht|meegemaakt|verbaasd|ontdekt|bijzonder|verrast|elke ochtend|iedere avond|al \d+ jaar'):
        return idee('Herinnering', 'Wat is hier veranderd sinds die eerste herinnering?',
                    'Een persoonlijke ervaring geeft aanleiding om bij bewoners naar een eigen herinnering te vragen.',
                    'Zoek een vrijwillige verteller. Laat diegene een voorwerp of plek uit het verhaal aanwijzen. Houd de oorspronkelijke tip privé.')
    if len(omschrijving.split())>=12 and heeft(r'nooit verwacht|valt.{0,12}op|wist je|nergens anders|de enige|uniek in|heel bijzonder|ongelooflijk|verbaas|versteld|heel apart|bij toeval|typisch voor|onverwacht|grappig|bij toeval|bijzonder om'):
        return idee('Opmerkelijk detail', 'Wat valt je hier pas op als je er langer woont?',
                    'De toelichting wijst op een ervaring die afwijkt van een gewone plaatsbeschrijving.',
                    'Vraag een bewoner wat deze plek uniek maakt en zoek een controleerbaar voorbeeld op locatie.')
    return achtergrond(omschrijving)


def regel(tip_id, code, toelichting, keuze, methode=VERSIE):
    return (tip_id, code, '1' if toelichting else '0', methode, *keuze)


def met_gebied(code, gebied):
    # Gebruik dezelfde plaatsindeling als bij de tip, ook bij bijgewerkte CBS-grenzen.
    data = json.dumps([code, *gebied], ensure_ascii=False)
    return hashlib.sha256(data.encode()).hexdigest()[:16]


def analyse(tip_id, p, gebied=()):
    return regel(tip_id, met_gebied(revisie(p), gebied), bool(str(p.get('description') or '').strip()), beoordeel(p))


def opslaan(rijen, sql):
    # Behoud inhoudelijke beoordeling bij ongewijzigde bron. Schrijf revisie als laatste.
    velden = 'toelichting klasse soort vraag aanleiding controle bron beoordeeld methode revisie'.split()
    redactie = "VALUES(methode) LIKE 'Redactieronde %'"
    wijzig = f"{redactie} OR revisie<>VALUES(revisie) OR (methode<>VALUES(methode) AND methode NOT LIKE 'Redactieronde %')"
    eerdere = f"eerdereBron=IF({redactie},'',IF(revisie<>VALUES(revisie) AND bron<>'',bron,eerdereBron)),"
    return ('INSERT INTO buurt_verhaal(id,revisie,toelichting,methode,klasse,soort,vraag,aanleiding,controle,bron,beoordeeld) VALUES '+
            ','.join('('+','.join(map(sql,r))+',UTC_TIMESTAMP(3))' for r in rijen)+
            ' ON DUPLICATE KEY UPDATE '+eerdere+
            ','.join(f'{v}=IF({wijzig},VALUES({v}),{v})' for v in velden))
