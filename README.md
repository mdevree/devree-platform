# De Vree Makelaardij — Kantoor Platform

Centraal kantoor platform dat alle systemen van De Vree Makelaardij met elkaar verbindt.

## Modules

De onderstaande lijst volgt de navigatie in `src/components/layout/Sidebar.tsx`.

- **Dashboard** — Tijdsgebonden begroeting, geprioriteerde actielijst, openstaande voorstellen met kijkgedrag, agenda van vandaag en systeemgezondheid
- **Kansen** — Actielijst op basis van Realworks-objectmutaties, zoekprofielen en Mautic websitegedrag. Signaleert o.a. actieve interesse en nieuwe woningmatches; per kans oppakken, negeren of een concept laten maken
- **Telefonie** — Live call popups, call history, Mautic CRM koppeling, notities per gesprek, contact detail panel met AI data profiel en de PBX-opvang (terugbelverzoeken, ingesproken berichten, opnames)
- **Digitale medewerker** — Beheerbare agentprofielen, taakprofielen, outbound AI-belkaarten voor bezichtigingsopvolging, Mautic, n8n info-mail en concept follow-up
- **Kennisbank** — Semantisch doorzoekbare taxatiekennis (NWWI-instructies en -updates, normen, interne richtlijnen, literatuur en eigen gevalideerde rapporten) met AI-antwoord en bronvermelding
- **Projecten** — Woningdossiers (Verkoop / Aankoop / Taxatie) gekoppeld aan taken, gesprekken, Mautic contacten en Notion. Bevat dossier tab met commerciële gegevens, kadastrale info, kosten, promotiepakketten, voorstel-flow, opdracht tot dienstverlening, facturatie, taxatiechecklist en woning-workflows. Projecten kunnen worden samengevoegd
- **Debiteurencontrole** — Centraal overzicht van projecten zonder debiteurenkoppeling, adreswaarschuwingen, verlopen of niet-gesynchroniseerde platformfacturen en taxaties die klaarstaan om te factureren
- **Contacten** — Mautic CRM overzicht met zoekfunctie, contactdetails bewerken, AI data profiel, contacthistorie en email activiteit. Nieuw contact aanmaken direct vanuit de pagina
- **Nieuwsbrief** — Inbox met kandidaat-items, nieuwsbrief samenstellen uit blokken (hero, tekst, linklijst, CTA) en exporteren als Mautic-e-mail, inclusief segment- en prestatiecijfers
- **Pipeline** — Kanban-board op basis van `verkoopgesprek_status` uit Mautic, met interesse-scores en AI profielen
- **Agenda** — Realworks agendakoppeling: dag- en weekweergave per medewerker, auto-koppeling van woningprojecten via `agobjcode`, enrichment van kijkersgegevens via Mautic, PDF-contextendpoint en cheatsheet voor bezichtigingsvoorbereiding, plus persoonlijke afspraakbevestigingen met video
- **Taken** — Kanban + tabeloverzicht, per makelaar en centraal voor binnendienst, met tijdregistratie per taak
- **Buurtdata** — Opzoeken van wijkdata op basis van postcode + huisnummer via n8n. Genereert een printbaar rapport met: BAG-gegevens, leefbaarheidsscore, bevolkingssamenstelling, huishoudens, woningmarkt, inkomen, bereikbaarheid, klimaat, geluidsbelasting, luchtkwaliteit en optionele Fridu Radar-omgevingssignalen. Beschikbaar als interne tool (authenticated) én als publieke lead generator via `/buurtdata-rapport` (WordPress shortcode `[buurtdata_rapport]`)
- **Contacten en leads** — Leadregistratie met routehistorie, projectkoppelingen, adviseurkoppeling, prioriteit, tags en export
- **Samenwerkingen** — Hypotheekadviseurs, hypotheekdoorverwijzingen (handmatig én automatisch uit mailverkeer) en VvE-gesprekken met statistieken per adviseur
- **Realiteitscan** — Lokale analyse van een Realworks "Overzicht"-export (`.xls`): budget-, prijsklasse-, soort- en energielabelgrafieken, concessie-inzicht en resultatentabel om verwachtingen van verkopers en kopers te toetsen. De upload wordt alleen in het geheugen verwerkt en niet opgeslagen
- **Facebook Triggers** — Beheer van keyword- en DM-antwoorden voor de Facebook/n8n workflow
- **WhatsApp** — Inbox/conversaties via Evolution/WAHA, plus conceptberichten vanuit de digitale medewerker, afspraakbevestigingen en PBX-serviceberichten
- **Feedback** — Medewerkers melden problemen, verbeteringen en ideeën vanuit elke pagina; centraal opvolgen met status en prioriteit
- **Systeemcontrole** — Gezondheid van Realworks-sync (events, quarantaine, schrijfwachtrijen), objectmutaties, PBX-opvang, datakwaliteit van contacten en build-informatie van de draaiende image
- **Instellingen** — Key-value platforminstellingen (`AppSetting`), onder meer voor de automatische bezichtiging-opvolging

Daarnaast, niet als eigen menu-item:

- **Publieke klantpagina's** — Voorstel/OTD (`/voorstel/[token]`), persoonlijke afspraakbevestiging (`/afspraak/[token]`) en de buurtdata lead generator (`/buurtdata-rapport`)
- **Tijdregistratie** — Timer per taak (start/pauze/stop) + handmatig tijd toevoegen, logboek van sessies, beschikbaar via API
- **Mautic** — CRM contacten opzoeken, aanmaken en bijwerken (inclusief AI data profiel, contacthistorie en email activiteit)
- **Realworks Browser Extensie** — Chrome-extensie voor Realworks → n8n/platform sync, backup/discovery captures en terugschrijftaken naar Realworks
- **Marktdata** — Objectmutaties van collega-makelaars worden als `MarketObject` bewaard en publiek ontsloten als geaggregeerde marktcijfers voor de website
- **Advertentie-attributie** — Touchpoints van de website (gclid/gbraid/wbraid, UTM, Calendly-stappen) worden vastgelegd en zijn exporteerbaar als Google Ads offline-conversies
- **Notion** — Bidirectionele sync via n8n webhooks

## Tech Stack

Next.js · TypeScript · Tailwind CSS · Prisma · MySQL · NextAuth.js · Docker

Node 24 (zie `engines` in `package.json`), React 19, Recharts voor grafieken en `xlsx` voor de realiteitscan-import.

---

## Verdiepende documentatie

Dit bestand is het overzicht. Deze documenten in `docs/` gaan dieper op één onderdeel in:

| Document | Onderwerp |
|----------|-----------|
| `docs/systemen-overzicht.md` | Alle systemen in de stack, productieadressen en uitgevoerde productiechecks |
| `docs/roadmap-systemen.md` / `docs/uitvoerplan-systemen.md` | Planning en uitvoerplan per systeem |
| `docs/deployment.md` | Deployprocedure en herstelstappen |
| `docs/otd-verkoopflow.md` | Voorstel- en OTD-flow voor verkoop |
| `docs/afspraakbevestigingen.md` | Persoonlijke afspraakbevestigingen met video |
| `docs/pbx-reception.md` / `docs/pbx-reception-validation.md` | PBX-opvang, keuzemenu en validatie |
| `docs/hypotheek-doorverwijzingen.md` | Hypotheekdoorverwijzingen, mailverwerking en uitrol |
| `docs/woning-aanmelden-platform.md` | Woning aanmelden en AI-aanvullen vanuit het dossier |
| `docs/contracts/*.md` | Datacontracten: AI-caller, `contact-v1`, `invoice-create-v1`, Realworks contact/woning/kadaster |
| `pbx/ai-belassistent-notities.md`, `pbx/devree-ai-bridge/README.md` | Bridge-details, herstelcommando's en testbevindingen |
| `CLAUDE.md` | Werkafspraken voor agents die aan dit platform werken |

---

## Digitale medewerker en PBX

Het platform kan digitale medewerker-profielen, taakprofielen en AI-belkaarten beheren voor opvolging na bezichtigingen. Een medewerker moet elke call handmatig vrijgeven door exact `BEL` te bevestigen. Daarna start het platform via n8n en de PBX bridge een outbound call op de aparte PBX-server.

### Architectuur

```mermaid
flowchart LR
  Platform["Kantoor Platform<br>/api/ai/call-jobs"] --> N8NStart["n8n<br>Start Caller workflow"]
  N8NStart --> Bridge["PBX bridge<br>136.144.249.189:3099"]
  Bridge --> Asterisk["Asterisk / FreePBX"]
  Asterisk --> AI["Asterisk AI Voice Agent<br>Google Live"]
  AI --> Bridge
  Bridge --> Results["Platform<br>/api/ai/call-results"]
  Results --> N8NMail["n8n<br>Info-mail workflow"]
  Results --> FollowUp["Mautic / concept follow-up"]
```

### Belkaart-flow

1. Het platform maakt een `AiCallJob` aan vanuit agenda/context of als handmatige testkaart.
2. De kaart staat op `ready` totdat een medewerker hem expliciet goedkeurt met `BEL`.
3. `POST /api/ai/call-jobs/[id]/start` stuurt de kaart naar de n8n start-workflow.
4. n8n roept de PBX bridge aan op `POST /start`.
5. De bridge weigert calls zonder approval-blok en maakt daarna een eenmalige outbound campaign/lead in Asterisk AI Voice Agent.
6. Na afloop post de bridge transcript, samenvatting, klantvragen, opvolging en links terug naar `/api/ai/call-results`.
7. Het platform zet de job op `completed`, queued de info-mail naar `info@` via n8n en maakt follow-up concepten klaar.

### Productiecomponenten

| Component | Locatie |
|-----------|---------|
| Platform | `ghcr.io/mdevree/devree-platform` op `136.144.253.219` |
| PBX server | `136.144.249.189` |
| PBX bridge | `/opt/devree-ai-bridge/app.py`, service `devree-ai-bridge.service` |
| Bridge health | `http://127.0.0.1:3099/health` op de PBX |
| AI engine | Docker container `ai_engine` op de PBX |
| AI context | `devree_bezichtiging_followup` |
| Admin UI | `http://pbx.devreemakelaardij.nl:3003/`, alleen via trusted firewall IP's |
| Info-mail | n8n workflow `AI Belassistent - Info Email` |

### Gespreksregels

- Altijd de volledige naam **De Vree Makelaardij** gebruiken.
- Kort openen, reden noemen en vragen of het uitkomt.
- Concreet vragen naar algemene indruk, interesse, twijfels en klantvragen.
- Geen technische woninginformatie, documenten of links beloven tenzij die expliciet in de belkaart/linkcontext staan.
- Technische of objectspecifieke vragen letterlijk noteren en doorzetten naar een collega.
- Maximaal vier punten samenvatten, vragen of dit klopt, correcties verwerken en daarna zelf ophangen.

### Operationele aandachtspunten

- Live tests moeten direct na opnemen met een korte begroeting starten; stilte kan door AMD terecht als voicemail/initial silence worden gezien.
- De PBX-firewall is streng. Voor de admin UI op poort `3003` moet het actuele publieke IP in de trusted-zone staan.
- De huidige PBX heeft beperkte RAM-capaciteit. Voor stabiele realtime audio is minimaal 2 GB RAM wenselijk, liever 4 GB.
- Details, herstelcommando's en testbevindingen staan in `pbx/ai-belassistent-notities.md` en `pbx/devree-ai-bridge/README.md`.

---

## Voorstel en opdracht tot dienstverlening

Het platform ondersteunt een semi-automatische verkoopopdracht-flow voor woningen die richting verkoop gaan. Het doel is niet blind automatiseren, maar veilig voorbereiden: gegevens verzamelen, opdrachtgever laten controleren, kantoor informeren en daarna pas een Documenso-concept klaarmaken.

### Flow

1. Een project bevat objectdata, commerciële afspraken, kosten, kadastrale gegevens en gekoppelde Mautic-contacten.
2. Via het dossier kan een voorstel-link worden gemaakt. De publieke URL heeft de vorm `/voorstel/[token]`.
3. De voorstelpagina toont woning, vraagprijs, courtage, aanvaarding, verkoopmethode, publiciteitskosten, energielabel en eventuele quickscan fundering.
4. Onder **Gegevens voor de opdracht** controleert de opdrachtgever de bekende gegevens. Bestaande opdrachtgevers kunnen worden aangepast; een extra opdrachtgever staat als actiekaart naast de bestaande kaart.
5. Klanten kunnen kiezen voor direct starten of toekomstig aanbod, stille verkoop aanvinken, energielabel/quickscan-keuzes maken en opmerkingen invullen.
6. Bij akkoord maakt het platform een Documenso-concept klaar. De klant krijgt niet direct een tekenlink; kantoor controleert eerst en de makelaar tekent eerst.
7. Na ondertekening wordt de digitale klantomgeving op Move.nl aangemaakt.

### Veiligheidsregels

- Previewlinks mogen met `?preview=1` worden geopend; dit registreert geen view-tracking.
- De voorstelpagina mag geen interne termen zoals Realworks tonen. Gebruik klanttaal zoals "aangeleverde gegevens" en "gegevens uit het Kadaster".
- Akkoord geeft geen directe klantredirect naar Documenso. De bevestiging zegt dat de opdracht wordt gecontroleerd en dat de klant later per e-mail een uitnodiging krijgt.
- Bij akkoord wordt een mail naar `info@devreemakelaardij.nl` gestuurd met alle ingevulde gegevens als back-up.
- Bij "Vraag of opmerking versturen" wordt ook een back-upmail gestuurd met alle ingestuurde velden.
- De n8n workflow `AI Belassistent - Info Email` accepteert ook generieke HTML-mails voor deze kantoor-notificaties.
- Gekoppelde bestaande opdrachtgevers mogen alleen worden bijgewerkt als hun Mautic-contact aan het project gekoppeld is.

### Gegevens en velden

- Mautic blijft leidend voor contactdata.
- Persoonsveld `geboortedatum` is een algemeen Mautic-contactveld, geen OTD-specifiek veld.
- OTD-specifieke contactvelden zijn onder andere `otd_aanhef`, `otd_initialen`, `otd_voornamen`, `otd_geboorteplaats` en `otd_burgerlijke_staat`.
- Datumweergave op de klantpagina is `DD-MM-YYYY`; HTML date-inputs gebruiken intern `YYYY-MM-DD`.
- Realworks/n8n probeert geboortedatum uit meerdere veldnamen te lezen, waaronder `birthdate`, `birth_date`, `date_of_birth`, `rbirthdate`, `prbirthdate` en `dob`.

### Klantteksten

- Publiciteitskosten: "Dit is het maximale budget voor de presentatie van de woning, zoals Funda, fotografie, meetrapport, 360 graden foto's, video en plattegronden."
- Energielabel: "Indien gewenst zetten wij de opdracht voor u uit om een energielabel te laten opmaken. Een energielabel is verplicht voordat we de woning online publiceren. Als u al een energielabel heeft of dit zelf regelt, kunt u dat aangeven."
- Quickscan fundering wordt alleen getoond als `kostenBouwkundig > 0`. Bij FunderMaps hoog risico kan worden verwezen naar het artikel over funderingsrisico.

### Productiecomponenten

| Component | Locatie |
|-----------|---------|
| Voorstelpagina | `/voorstel/[token]` |
| Preview zonder tracking | `/voorstel/[token]?preview=1` |
| Voorstel opslaan | `POST /api/projecten/[id]/otd/proposal` |
| Voorstellink maken/intrekken | `POST /api/projecten/[id]/otd/proposal-link` |
| Akkoord API | `POST /api/public/otd/proposal/[token]/accept` |
| Opmerking API | `POST /api/public/otd/proposal/[token]/remarks` |
| View- en kijktijdregistratie | `POST /api/public/otd/proposal/[token]/events` |
| PDF generatie | `GET /api/projecten/[id]/otd/pdf` |
| Documenso concept | `POST /api/projecten/[id]/otd/documenso` |
| Documenso bijlage (publiek) | `GET /api/public/documenso/otd-attachment/[itemId]` |
| Documenso ondertekenwebhook | `POST /api/webhooks/documenso` |
| Realworks-intake voor OTD | `POST /api/otd/intake/realworks` |
| Kadastrale intake (extensie, CORS) | `POST /api/otd/intake/realworks/kadaster` |
| Kantoor notificatie | n8n `AI Belassistent - Info Email` |

De Documenso-webhook accepteert het geheim als `x-documenso-secret`, `x-webhook-secret`, `Authorization: Bearer` of een `secret` in de body (`DOCUMENSO_WEBHOOK_SECRET`, valt terug op `N8N_WEBHOOK_SECRET`). Bij `DOCUMENT_SIGNED` / `DOCUMENT_COMPLETED` zet het platform het project op `OTD_ONDERTEKEND`, maar nooit terug vanaf een latere status (`ACTIEF` t/m `AFGEROND`).

De bijlage-route bestaat zodat Documenso vaste bijlagen kan ophalen zonder dat de klant een interne URL als `kantoor.devreemakelaardij.nl` te zien krijgt. Voortgang en kijkgedrag van openstaande voorstellen komen terug op het dashboard.

#### Promotiepakketten

Bij verkoopvoorstellen kiest het dossier een Funda-pakket (Brons/Zilver/Goud) en een fotografiepakket (Basis/Compleet/Compleet+). Tarieven en de regels staan in `src/lib/promotion.ts`, met een versienummer per tariefronde en aparte huurtarieven. Bij Funda Zilver en Goud is fotografie Basis niet toegestaan. Alle bedragen zijn inclusief btw; fotografietarieven gelden tot en met 150 m², daarboven rekent de fotograaf een toeslag per extra m² tot maximaal 400 m². Die toeslag zit bewust niet in het getoonde totaal.

### Aankoopvoorstel

Dezelfde voorstel-flow bestaat voor aankoopprojecten (`type = AANKOOP`). De publieke pagina, PDF, Documenso-concept en notificaties branchen op het projecttype; de verkoopflow blijft ongewijzigd.

- Aankoopprojecten worden voorlopig handmatig aangemaakt; er is geen Realworks-intake voor aankoop.
- De statusflow kent geen offertefase: een voorstellink zet het project direct op `OTD_VERSTUURD`.
- De klantpagina toont tarieven, werkgebied en werkzaamheden. De klant controleert alleen de opdrachtgevergegevens, kan opdrachtgevers toevoegen/aanpassen, opmerkingen sturen en akkoord geven. Er zijn geen verkoopstart-, energielabel- of quickscankeuzes.
- Tarieven hebben platformdefaults (incl. BTW) en zijn per project aanpasbaar in het dossier: € 3.000 vast tarief (max 5 woningen binnen het werkgebied), € 100 toeslag per extra woning, € 750 intrekking, € 500 ontbinding binnen bedenktijd, € 500 bij niet doorzetten na een geaccepteerd bod. `null` betekent standaardtarief; de PDF toont nooit lege bedragen.
- Standaard werkgebied: circa 30 minuten reistijd vanaf kantoor Spijkenisse (gemeenten Nissewaard en Voorne aan Zee, plus Rozenburg, Pernis en Hoogvliet). Per project aanpasbaar via `aankoopWerkgebied`.
- De aankoop-OTD-PDF volgt het NVM-aankoopdocument: werkzaamhedenlijst, ACV 2018 én Aankoopvoorwaarden 2026, bedenktijdartikelen en bijlagen (ACV, Aankoopvoorwaarden 2026, NVM Klachtenprocedure, Privacyverklaring).
- Documenso-bijlagen voor aankoop staan in `DOCUMENSO_OTD_AANKOOP_ATTACHMENT_ITEM_IDS` (ACV-item plus het Aankoopvoorwaarden 2026-item; dit item moet in Documenso geüpload zijn vóór livegang).
- Bij een wissel van projecttype worden openstaande voorstellinks automatisch ingetrokken.

---

## API Overzicht

De meeste endpoints accepteren twee authenticatiemethoden:

1. **Sessie-cookie** — standaard voor gebruik vanuit de browser (NextAuth)
2. **`x-webhook-secret` header** — voor server-to-server aanroepen (n8n, externe systemen)

```
x-webhook-secret: <N8N_WEBHOOK_SECRET>
```

Webhooks (POST naar `/webhook`) gebruiken uitsluitend de `x-webhook-secret` header.

Uitzonderingen met een eigen regime:

| Groep | Authenticatie |
|-------|---------------|
| `/api/pbx/*` | `Authorization: Bearer <PBX_SERVICE_SECRET>` (min. 32 tekens, timing-safe vergeleken) |
| `/api/kennis/*` | Sessie of `x-webhook-secret` met `RAG_INGEST_SECRET`; import vereist de rol `manager` of `makelaar` |
| `/api/webhooks/documenso` | `DOCUMENSO_WEBHOOK_SECRET` via header, bearer of body |
| `/api/mautic/events/webhook` | `MAUTIC_WEBHOOK_SECRET` (valt terug op `N8N_WEBHOOK_SECRET`) |
| `/api/webhooks/whatsapp` | `WHATSAPP_WEBHOOK_SECRET` / `EVOLUTION_WEBHOOK_SECRET` |
| `/api/public/*` | Publiek. Klantpagina's werken op een token; `/api/public/buurtdata`, `/api/public/market-stats` en `/api/public/ads-touchpoints` zijn open |
| `/api/calls/stream` | Publiek (SSE) |

---

### Authenticatie

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET / POST` | `/api/auth/[...nextauth]` | NextAuth.js sessie afhandeling (login, logout, session check) |

---

### Digitale medewerker `/api/ai`

Alle server-to-server calls gebruiken `x-webhook-secret`.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET/PATCH` | `/api/ai/agent-profile` | Beheer het standaardprofiel van de digitale medewerker |
| `GET/PATCH` | `/api/ai/tasks` | Beheer taakprofielen zoals `bezichtiging_nabellen` |
| `GET` | `/api/ai/caller-status` | Controleert of caller, start-webhook en info-mail zijn geconfigureerd |
| `GET` | `/api/ai/call-jobs` | Laat de laatste belkaarten zien, optioneel gefilterd op status |
| `POST` | `/api/ai/call-jobs` | Maakt een belkaart aan vanuit `agendaAfspraakId` of handmatige payload |
| `PATCH` | `/api/ai/call-jobs/[id]` | Werkt een belkaart bij |
| `POST` | `/api/ai/call-jobs/[id]/start` | Start alleen na menselijke goedkeuring met `approvalText: "BEL"` |
| `POST` | `/api/ai/call-results` | Ontvangt resultaten van de PBX bridge en queued opvolging |
| `GET` | `/api/ai/follow-up-drafts` | Conceptopvolging, standaard alleen actief: `draft`, `approved`, `failed` |
| `POST` | `/api/ai/follow-up-drafts` | Maak een concept voor WhatsApp of e-mail; verzendt nog niets |
| `PATCH` | `/api/ai/follow-up-drafts/[id]` | Werk status/body/metadata van een concept bij |
| `POST` | `/api/ai/follow-up-drafts/[id]/send` | Verzend een goedgekeurd concept via de ingestelde provider |
| `POST` | `/api/ai/follow-up-drafts/prepare-bezichtigingen` | Maak WhatsApp-concepten bij een concrete aanleiding na een bezichtiging (skipt recent contact); body `{ dryRun?: true }` |
| `GET` | `/api/ai/follow-up-drafts/prepare-bezichtigingen` | Rapportage van de laatste automatische run |
| `GET` | `/api/ai/link-catalog` | Geeft toegestane links voor AI/follow-up: aanbod, vragen, verkoop, aankoop en taxatie |
| `POST` | `/api/ai/link-catalog/sync` | Synchroniseert linkcatalogus vanuit WordPress en vaste dienstlinks |

#### Handmatige testkaart

```json
{
  "source": "manual_test",
  "contactName": "Sanne de Jong",
  "contactPhone": "0612636255",
  "language": "nl",
  "propertyTitle": "Kikkerven 255",
  "propertyAddress": "Kikkerven 255",
  "propertyUrl": "https://www.devreemakelaardij.nl/aanbod/",
  "context": {
    "test": true,
    "callGoals": [
      "vraag of het uitkomt",
      "vraag naar algemene indruk",
      "vraag of de woning nog interessant is",
      "noteer technische vragen letterlijk"
    ]
  },
  "scriptPreview": "Opening: Goedemiddag Sanne, met de digitale assistent van De Vree Makelaardij. Komt het uit?"
}
```

#### Start-call approval

```json
{
  "startedBy": "medewerker",
  "reviewedBy": "medewerker",
  "humanApproved": true,
  "approvalText": "BEL"
}
```

#### Follow-up concepten en linkactiviteit

`GET /api/ai/follow-up-drafts` accepteert `status=active|draft|approved|sent|rejected|alle`. De digitale medewerker toont standaard alleen actieve concepten, zodat oude verzonden of afgewezen concepten de interface niet vervuilen.

Drafts worden verrijkt met `activity` uit `MauticEvent` op basis van `mauticContactId`, meegestuurde URL's en `rcode`. Daardoor kan de UI laten zien of een woninglink of andere opvolg-link al is bezocht. Voor WhatsApp-links naar de eigen website is `page.hit` het belangrijkst; voor Mautic-mails is `email.click` relevant.

#### Automatische bezichtiging-opvolging

De n8n-workflow `Bezichtiging Follow-up Concepten` roept elk uur `POST /api/ai/follow-up-drafts/prepare-bezichtigingen` aan. Het platform zet dan WhatsApp-**concepten** klaar (purpose `bezichtiging_followup`, createdBy `auto_bezichtiging`) voor bezichtigingen van de afgelopen twee weken. Vanaf 24 uur komen alleen een vraag of toezegging die al aan de beurt is in aanmerking. Vanaf de derde werkdag kan ook een onderbouwde woningmatch of geverifieerde prijswijziging aanleiding zijn. Bij een vervolgafspraak of zonder aanleiding slaat het platform de kijker over. Er wordt nooit automatisch verzonden; goedkeuren en verzenden loopt via de Concepten-tab.

Een bezichtiging wordt overgeslagen (met zichtbare reden) bij recent contact: uitgaande WhatsApp ná de bezichtiging, inkomende WhatsApp vanaf 48 uur ervóór (lopend gesprek), een beantwoord telefoongesprek of verstuurde Mautic-mail ná de bezichtiging, een ander openstaand concept voor hetzelfde contact, of een actieve AI-belkaart voor dezelfde afspraak. Idempotent via de unieke combinatie `agendaAfspraakId` + `purpose` op `FollowUpDraft`.

Instellingen (venster, caps, rcode-tracking, aan/uit) staan in `AppSetting` key `bezichtiging_followup`; de laatste run-rapportage in `bezichtiging_followup_last_run`. Afspraken zonder contactkoppeling worden eerst (gecapt) verrijkt via de bestaande enrich-logica.

---

### Taken `/api/taken`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/taken` | Haal taken op met filters en paginering |
| `POST` | `/api/taken` | Maak een nieuwe taak aan |
| `PATCH` | `/api/taken` | Werk een bestaande taak bij |
| `DELETE` | `/api/taken` | Verwijder een taak |
| `POST` | `/api/taken/webhook` | Verwerk taken van n8n / Notion sync |

#### `GET /api/taken` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `status` | `string` | Filter op status. Meerdere mogelijk: `open,bezig,afgerond` |
| `priority` | `string` | Filter op prioriteit. Meerdere mogelijk: `laag,normaal,hoog,urgent` |
| `category` | `string` | Filter op categorie: `binnendienst`, `verkoop`, `aankoop`, `taxatie`, `administratie` |
| `assigneeId` | `string` | Filter op toegewezen gebruiker (ID) |
| `projectId` | `string` | Filter op project (ID), of `none` voor taken zonder project |
| `search` | `string` | Zoekterm — doorzoekt titel en beschrijving |
| `dueDateFrom` | `ISO 8601` | Taken met deadline op of na deze datum |
| `dueDateTo` | `ISO 8601` | Taken met deadline op of voor deze datum |
| `sortBy` | `string` | Sorteerveld: `status` \| `priority` \| `dueDate` \| `createdAt` \| `completedAt` \| `title` (standaard: `status`) |
| `sortOrder` | `string` | `asc` of `desc` (standaard: `asc`) |
| `page` | `number` | Paginanummer (standaard: `1`) |
| `limit` | `number` | Aantal resultaten per pagina (standaard: `50`, max: `200`) |

**Response:**
```json
{
  "tasks": [...],
  "pagination": { "page": 1, "limit": 50, "total": 120, "pages": 3 }
}
```

Elke taak bevat ook `totalTimeSpent` (seconden) en `timerStartedAt` (null als timer niet loopt).

#### `POST /api/taken` — Body

| Veld | Vereist | Omschrijving |
|------|---------|--------------|
| `title` | ✅ | Taaknaam |
| `assigneeId` | ✅ | ID van de toegewezen gebruiker |
| `description` | | Toelichting |
| `priority` | | `laag` \| `normaal` \| `hoog` \| `urgent` (standaard: `normaal`) |
| `category` | | Categorie |
| `dueDate` | | Deadline (ISO 8601) |
| `projectId` | | Koppelen aan een project |
| `notionPageId` | | Notion pagina ID voor sync |

#### `PATCH /api/taken` — Body

Stuur `id` + de velden die je wilt bijwerken. Bij `status: "afgerond"` wordt `completedAt` automatisch ingesteld.

#### `DELETE /api/taken` — Body

```json
{ "id": "taak-id" }
```

#### `POST /api/taken/webhook` — Notion/n8n sync

Header: `x-webhook-secret`

| Veld | Omschrijving |
|------|--------------|
| `action` | `create` \| `update` \| `delete` |
| `title` | Taaknaam |
| `assigneeEmail` | Wordt omgezet naar gebruiker-ID |
| `projectNotionPageId` | Wordt omgezet naar project-ID |
| `notionPageId` | Gebruikt als unieke sleutel voor upsert |
| `status`, `priority`, `category`, `dueDate`, `description` | Optionele taakvelden |

---

### Tijdregistratie `/api/taken/[id]/timer`

Per taak kan tijd worden bijgehouden via een timer of handmatige invoer. Elke sessie wordt opgeslagen als `TimeEntry`.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/taken/[id]/timer` | Haal de huidige timerstatus op |
| `POST` | `/api/taken/[id]/timer` | Start, pauzeer of stop de timer |
| `PATCH` | `/api/taken/[id]/timer` | Voeg handmatig tijd toe |
| `DELETE` | `/api/taken/[id]/timer` | Reset alle tijdregistratie voor deze taak |

#### `GET /api/taken/[id]/timer` — Response

```json
{
  "isRunning": true,
  "timerStartedAt": "2025-01-15T09:00:00.000Z",
  "totalTimeSpent": 3600,
  "currentSessionSeconds": 420,
  "totalSeconds": 4020,
  "entries": [
    {
      "id": "...",
      "startedAt": "2025-01-15T08:00:00.000Z",
      "stoppedAt": "2025-01-15T09:00:00.000Z",
      "duration": 3600
    }
  ]
}
```

#### `POST /api/taken/[id]/timer` — Body

```json
{ "action": "start" }
```

| Actie | Omschrijving |
|-------|--------------|
| `start` | Start een nieuwe sessie (fout als timer al loopt) |
| `pause` | Sluit de lopende sessie af en sla de duur op |
| `stop` | Zelfde als pause, bedoeld als definitief stoppen |

#### `PATCH /api/taken/[id]/timer` — Handmatig tijd toevoegen

Gebruik dit als je vergeten bent de timer te starten. Er wordt een `TimeEntry` aangemaakt met de berekende start/stop tijden.

```json
{ "hours": 1, "minutes": 30 }
```

**Response:**
```json
{
  "action": "added",
  "addedSeconds": 5400,
  "totalTimeSpent": 9000
}
```

#### `DELETE /api/taken/[id]/timer`

Reset `totalTimeSpent` naar `0`, verwijdert alle `TimeEntry` records en stopt een eventueel lopende timer.

---

### Projecten `/api/projecten`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/projecten` | Haal projecten op met filters en paginering |
| `POST` | `/api/projecten` | Maak een nieuw project aan |
| `PATCH` | `/api/projecten` | Werk een bestaand project bij |
| `DELETE` | `/api/projecten` | Verwijder een project (ontkoppelt taken en calls eerst) |
| `GET` | `/api/projecten/[id]` | Haal één project op inclusief alle taken, calls en contacten |
| `POST` | `/api/projecten/[id]/contacts` | Koppel een Mautic contact aan een project |
| `DELETE` | `/api/projecten/[id]/contacts` | Ontkoppel een Mautic contact van een project |
| `GET` | `/api/projecten/merge` | Preview van het samenvoegen van twee projecten |
| `POST` | `/api/projecten/merge` | Voeg twee projecten samen (taken, calls en contacten verplaatst naar doelproject) |
| `GET` | `/api/projecten/pipeline` | Projecten per type (`VERKOOP`/`AANKOOP`/`TAXATIE`) voor de pipeline-kanban, terminale statussen uitgesloten |
| `GET` | `/api/projecten/[id]/bezichtigingen` | Bezichtigingen bij een project, uit de lokale agenda-afspraken |
| `POST` | `/api/projecten/[id]/woning-workflows` | Start de n8n-workflow `woning-aanmelding-platform` (`action: "aanmelding"`) of `woning-ai-aanvullen-platform` (`action: "ai"`) |
| `POST` | `/api/projecten/webhook` | Verwerk projecten van n8n / Notion sync (upsert op `notionPageId`) |

#### `GET /api/projecten` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `type` | `string` | Filter op projecttype: `VERKOOP` \| `AANKOOP` \| `TAXATIE` |
| `statusGroup` | `string` | Filter op statusgroep: `lead` \| `active` \| `terminal` |
| `search` | `string` | Zoekterm — doorzoekt naam, adres, contactnaam en e-mail |
| `page` | `number` | Paginanummer (standaard: `1`) |
| `limit` | `number` | Aantal resultaten per pagina (standaard: `50`) |

**Response:**
```json
{
  "projects": [...],
  "pagination": { "page": 1, "limit": 50, "total": 34, "pages": 1 }
}
```

Elk project bevat:
- `_count.tasks` en `_count.calls` — aantal gekoppelde taken en gesprekken
- `calls` — lijst met calls inclusief `_count.notes` per gesprek
- `contacts` — gekoppelde Mautic contacten (via `ProjectContact`)
- `totalTimeSpent` — som van alle `totalTimeSpent` van gekoppelde taken (in seconden)

#### `POST /api/projecten` — Body

| Veld | Vereist | Omschrijving |
|------|---------|--------------|
| `name` | ✅ | Projectnaam |
| `type` | | `VERKOOP` \| `AANKOOP` \| `TAXATIE` (standaard: `VERKOOP`) |
| `projectStatus` | | Projectstatus conform `STATUS_FLOW` (standaard: `LEAD`) |
| `description` | | Omschrijving |
| `verkoopstart` | | `DIRECT` \| `UITGESTELD` \| `SLAPEND` (alleen bij VERKOOP) |
| `startdatum` | | Beoogde startdatum (bij UITGESTELD) |
| `startReden` | | Reden voor uitstel / slapend |
| `woningAdres` | | Adres van het object |
| `woningPostcode` | | Postcode van het object |
| `woningPlaats` | | Woonplaats van het object |
| `woningOppervlakte` | | Oppervlakte (vrij tekstveld, bijv. `"120 m²"`) |
| `kadGemeente` / `kadSectie` / `kadNummer` | | Kadastrale gegevens |
| `vraagprijs` | | Vraagprijs (VERKOOP) / Aankoopbudget (AANKOOP) / Taxatiewaarde (TAXATIE) in € |
| `courtagePercentage` | | Courtage percentage (bijv. `"1.2"`) |
| `verkoopmethode` | | Verkoopmethode (alleen VERKOOP) |
| `bijzondereAfspraken` | | Vrije tekst voor bijzondere afspraken |
| `kostenPubliciteit` / `kostenEnergielabel` / `kostenJuridisch` / `kostenBouwkundig` / `kostenIntrekking` / `kostenBedenktijd` | | Kostenposten in € (integers, alleen VERKOOP) |
| `contactName` / `contactPhone` / `contactEmail` | | Legacy contactvelden |
| `notionPageId` | | Notion pagina ID voor sync |
| `realworksId` | | Koppelt het project aan de woning op de website via Realworks ID |

#### `POST /api/projecten/[id]/contacts` — Body

```json
{ "mauticContactId": 123, "role": "opdrachtgever" }
```

Upsert — als het contact al gekoppeld is, wordt alleen de `role` bijgewerkt.

#### `DELETE /api/projecten/[id]/contacts` — Body

```json
{ "mauticContactId": 123 }
```

#### `POST /api/projecten/merge` — Body

```json
{ "sourceId": "project-id-1", "targetId": "project-id-2" }
```

Alle taken, calls en contacten van `sourceId` worden verplaatst naar `targetId`. `sourceId` wordt daarna verwijderd.

#### `POST /api/projecten/webhook` — Notion/n8n sync

Header: `x-webhook-secret`

Upsert op basis van `notionPageId`. Vereiste velden: `notionPageId`. Overige velden optioneel (zie POST body hierboven).

---

### Calls `/api/calls`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/calls` | Haal afgeronde calls op met filters en paginering |
| `PATCH` | `/api/calls/[id]/project` | Koppel of ontkoppel een call aan een project |
| `GET` | `/api/calls/[id]/notes` | Haal notities op van een gesprek |
| `POST` | `/api/calls/[id]/notes` | Voeg een notitie toe aan een gesprek (triggert optioneel webhook) |
| `DELETE` | `/api/calls/[id]/notes` | Verwijder een notitie (body: `{ "noteId": "..." }`) |
| `GET` | `/api/calls/stream` | Server-Sent Events (SSE) stream voor live call meldingen |
| `PATCH` | `/api/calls/[id]/contact` | Koppel of ontkoppel een Mautic contact aan een call |
| `POST` | `/api/calls/webhook` | Verwerk call events van n8n / Voys |

#### `GET /api/calls` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `direction` | `string` | `inbound` of `outbound` |
| `reason` | `string` | Reden van beëindiging (bijv. `completed`, `no-answer`, `busy`, `cancelled`) |
| `projectId` | `string` | Filter op gekoppeld project |
| `search` | `string` | Zoekterm — doorzoekt nummer, naam, contactnaam en bestemmingsnummer |
| `from` | `ISO 8601` | Calls vanaf deze datum |
| `to` | `ISO 8601` | Calls tot en met deze datum |
| `page` | `number` | Paginanummer (standaard: `1`) |
| `limit` | `number` | Aantal resultaten per pagina (standaard: `50`) |

Geeft alleen calls met `status: "ended"` terug.

#### `PATCH /api/calls/[id]/project` — Body

```json
{ "projectId": "project-id" }
```

Stuur `projectId: null` om de koppeling te verwijderen.

#### `POST /api/calls/[id]/notes` — Body

```json
{ "note": "Tekst van de notitie" }
```

Na opslaan wordt optioneel een webhook aangeroepen naar `CALL_NOTE_WEBHOOK_URL` met de volgende payload:

| Veld | Omschrijving |
|------|--------------|
| `noteId` | ID van de nieuwe notitie |
| `callId` | Unieke call-ID van het telefoniesysteem |
| `timestamp` | Tijdstip van het gesprek |
| `direction` | `inbound` of `outbound` |
| `callerNumber` | Beller telefoonnummer |
| `callerName` | Naam van de beller (indien beschikbaar) |
| `destinationNumber` | Bestemmingsnummer |
| `mauticContactId` | Gekoppeld Mautic contact ID |
| `contactName` | Naam van het Mautic contact |
| `projectId` | Gekoppeld project ID |
| `projectName` | Naam van het gekoppelde project |
| `note` | De notitietekst |
| `createdBy` | Naam van de medewerker die de notitie schreef |
| `createdAt` | Tijdstip van aanmaken |

#### `GET /api/calls/stream` — SSE

Geen authenticatie vereist. Verbind met dit endpoint voor real-time call events. Stuurt een heartbeat elke 30 seconden.

Event types: `connected`, `call-ringing`, `call-ended`

#### `POST /api/calls/webhook` — Voys/n8n call events

Header: `x-webhook-secret` (optioneel, afhankelijk van `N8N_WEBHOOK_SECRET` env var)

Verwerkt alle call statussen: `ringing`, `in-progress`, `ended`. Zoekt automatisch het contactnummer op in Mautic. Pusht events naar alle verbonden SSE clients.

---

### Gebruikers `/api/users`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/users` | Haal alle actieve gebruikers op |

**Response:**
```json
{
  "users": [
    { "id": "...", "name": "...", "email": "...", "role": "..." }
  ]
}
```

---

### Mautic `/api/mautic`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/mautic/contact?phone=0612345678` | Zoek een contact op telefoonnummer |
| `GET` | `/api/mautic/contact?id=123` | Haal een contact op via Mautic ID |
| `GET` | `/api/mautic/contact?id=123&full=1` | Haal volledig contact op (adres, tags, AI profiel) |
| `POST` | `/api/mautic/contact` | Maak een nieuw contact aan in Mautic |
| `PATCH` | `/api/mautic/contact` | Werk contact velden bij in Mautic |
| `GET` | `/api/mautic/contacts` | Haal contacten op met zoekterm en paginering |
| `GET` | `/api/mautic/contacts/pipeline` | Haal pipeline-contacten op (gefilterd op `verkoopgesprek_status`) |
| `GET` | `/api/mautic/events` | Haal email events op per contact (clicks en opens) |
| `GET` | `/api/mautic/events/summary` | Samenvatting van email activiteit per contact |
| `GET` | `/api/mautic/contact/[id]/history` | Contacthistorie: gesprekken, notities, afspraken, WhatsApp en projecten |
| `POST` | `/api/mautic/events/webhook` | Verwerk inkomende Mautic events: onder meer `email.click`, `email.open` en websitebezoeken |

#### `POST /api/mautic/contact` — Body

| Veld | Vereist | Omschrijving |
|------|---------|--------------|
| `firstname` of `lastname` | ✅ (één van beide) | Naam contactpersoon |
| `phone` | | Telefoonnummer |
| `mobile` | | Mobiel nummer |
| `email` | | E-mailadres |
| `company` | | Bedrijfsnaam |

#### `PATCH /api/mautic/contact` — Body

```json
{
  "id": 123,
  "fields": {
    "firstname": "Jan",
    "ai_profiel_data": "{\"Interesse\":\"Verkoop\",\"Fase\":\"Oriëntatie\"}"
  }
}
```

Kan elk Mautic contactveld bijwerken, inclusief het custom veld `ai_profiel_data` (JSON string).

#### `GET /api/mautic/contacts` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `search` | `string` | Zoekterm (naam, e-mail, telefoon) |
| `page` | `number` | Paginanummer (standaard: `1`) |
| `limit` | `number` | Aantal resultaten per pagina (standaard: `30`) |

#### `GET /api/mautic/events` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `contactId` | `number` | ✅ Mautic contact ID |
| `type` | `string` | Optioneel eventtype, bijv. `email.click` of `page.hit` |
| `limit` | `number` | Aantal events (standaard: `20`) |

#### `POST /api/mautic/events/webhook` — Body

Header: `x-webhook-secret`

Verwacht een Mautic webhook payload met tracking-events. Events worden opgeslagen in de lokale `MauticEvent` tabel en gebruikt in contactpanelen, pipeline, kansen en follow-up concepten.

#### AI Data Profiel

Het AI data profiel wordt opgeslagen als JSON-string in het Mautic custom veld `ai_profiel_data` (type: textarea). Dit is een vrij key-value object dat via het contact detail panel in de telefonie en contacten module beheerd kan worden.

Voorbeeld inhoud:
```json
{
  "Interesse": "Verkoop woning",
  "Fase": "Oriëntatie",
  "Budget": "€ 350.000 - € 450.000",
  "Tijdlijn": "6 maanden"
}
```

De velden zijn dynamisch — medewerkers kunnen vrij velden toevoegen, aanpassen en verwijderen.

#### Kijker kwalificatievelden

Gevuld door de browser extensie via `broker.response/save` in Realworks → n8n workflow `Realworks Lead Response → Mautic Kwalificatie`.

| Mautic alias | Type | Omschrijving |
|---|---|---|
| `kijker_eigen_woning` | boolean | Heeft de kijker een eigen woning? |
| `kijker_overweegt_verkoop` | boolean | Overweegt de kijker de eigen woning te verkopen? |
| `kijker_hypotheek_status` | select (`nee` / `ja` / `open`) | Status hypotheekadvies |
| `kijker_aanvrager_type` | select (`particulier` / `aankoopmakelaar`) | Type aanvrager |
| `kijker_lead_herkomst` | text | Herkomst van de lead (bijv. `Funda Lead`) |

#### AI sub-velden (gegenereerd door n8n AI-workflow)

| Mautic alias | Omschrijving |
|---|---|
| `ai_current_situation` | Huidige woonsituatie |
| `ai_housing_motivation` | Motivatie voor aankoop |
| `ai_budget_indication` | Budgetindicatie |
| `ai_timeline` | Gewenste tijdlijn |
| `ai_family_status` | Gezinssituatie |
| `ai_lifestyle_preference` | Leefstijlvoorkeuren |

#### Bezichtigingsvelden

| Mautic alias | Type | Omschrijving |
|---|---|---|
| `bezichtiging_notities` | textarea | Notities van makelaar na bezichtiging |
| `bezichtiging_interesse` | number (0-100) | Interessescore |
| `contact_type_bezichtiger` | text | Wordt automatisch `bezichtiger` bij lead response |
| `afspraak_intake_antwoord` | textarea | JSON met antwoorden op intakevragen |
| `zoeker_data` | textarea | JSON met zoekprofiel van de kijker |

---

### Agenda `/api/agenda`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/agenda` | Haal afspraken op per week of dag, gefilterd op medewerker |
| `POST` | `/api/agenda/sync` | Upsert Realworks agenda-afspraken vanuit n8n/browser-extensie |
| `POST` | `/api/agenda/[id]/enrich` | Koppel Mautic contact (via `agrcode`) en project (via `agobjcode`) aan afspraak |
| `GET` | `/api/agenda/[id]/context` | Volledige context voor PDF-generatie: afspraak + kijker + woning + historie |
| `GET` | `/api/agenda/[id]/cheatsheet/status` | Status van de bezichtigingscheatsheet voor een afspraak |
| `POST` | `/api/agenda/[id]/cheatsheet` | Start/registreert cheatsheet-generatie via n8n/Gotenberg/Nextcloud |
| `POST` | `/api/agenda/[id]/cheatsheet/verwerk` | Verwerkt het gegenereerde cheatsheet-resultaat |
| `POST` | `/api/agenda/[id]/lead` | Koppel of registreer leadinformatie bij een afspraak |
| `POST` | `/api/agenda/[id]/mautic-contact` | Koppel handmatig een Mautic-contact aan een afspraak |
| `DELETE` | `/api/agenda/[id]` | Verwijder een lokaal opgeslagen afspraak |
| `GET/POST` | `/api/agenda/[id]/appointment-confirmation` | Persoonlijke afspraakbevestiging ophalen of aanmaken (zie [Afspraakbevestigingen](#persoonlijke-afspraakbevestigingen)) |

#### `GET /api/agenda` — Query parameters

| Parameter | Type | Omschrijving |
|-----------|------|--------------|
| `weekStart` | `YYYY-MM-DD` | Maandag van de op te halen week (of startdatum bij dagweergave) |
| `medewerker` | `string` | Filter op medewerker (`medewerkerFullname` of `agowner`) |
| `view` | `dag\|week` | `dag` haalt één dag op, `week` haalt zeven dagen op |

Bij het ophalen worden afspraken met een `agobjcode` automatisch gekoppeld aan het bijbehorende `Project` via het `realworksId`-veld.

#### `POST /api/agenda/[id]/enrich`

Zoekt het Mautic contact op via het `agrcode` (Realworks relatiecode) van de afspraak en koppelt het project via `agobjcode`. Slaat `contactNaam`, `contactEmail`, `contactTelefoon`, `mauticContactId`, `projectId` en `enrichedAt` op.

#### `GET /api/agenda/[id]/context`

Gebruikt door n8n voor het genereren van een bezichtigings-PDF. Geeft terug:

- **`afspraak`** — begin, eind, type, omschrijving, locatie, memo, medewerker
- **`kijker`** — volledig Mautic-profiel inclusief:
  - `aiProfiel` — JSON-object met het AI-gegenereerde kennisprofiel
  - `aiAnalyse` — sub-velden: `huidigeSituatie`, `woningMotivatie`, `budgetIndicatie`, `tijdlijn`, `gezinssituatie`, `leefstijlVoorkeur`
  - `bezichtiging` — `notities`, `interesseScore`, `contactType`, `intakeAntwoord`, `zoekprofiel`
  - `kwalificatie` — `heeftEigenWoning`, `overwegtVerkoop`, `hypotheekStatus`, `aanvragerType`, `leadHerkomst`
- **`woning`** — WordPress ACF-data: foto, prijs, kenmerken, locatie, teksten (AI), media
- **`contactHistorie`** — eerdere afspraken van dezelfde kijker (op `agrcode`)
- **`project`** — gekoppeld verkoopproject

---

### Kansen `/api/kansen`

De kansenmodule combineert Realworks objectmutaties, zoekprofielen en Mautic websitegedrag tot concrete opvolgacties.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/kansen` | Overzicht voor de kansenpagina |
| `GET` | `/api/kansen/actions` | Actielijst uit `ActionOpportunity`, inclusief tellingen per status |
| `POST` | `/api/kansen/actions/[id]/dismiss` | Zet een kans op genegeerd/afgehandeld |
| `POST` | `/api/kansen/actions/[id]/pickup` | Markeer een kans als opgepakt |
| `POST` | `/api/kansen/actions/[id]/draft` | Laat n8n (`KANSEN_DRAFT_WEBHOOK_URL`) een conceptactie maken voor deze kans |
| `POST` | `/api/kansen/actions/draft-result` | Sla resultaat of concepttekst bij een kans op (terugkoppeling vanuit n8n) |
| `POST` | `/api/kansen/recalculate` | Herbereken kansen uit Realworks en Mautic data |
| `GET` | `/api/kansen/actieve-interesse` | Groepeert recente `page.hit` events per contact en woning |

`ActionOpportunity` wordt vooral gevoed door `/api/realworks/object-mutations/ingest` en `/api/realworks/searchers/ingest`. De recalculatie gebruikt een cooldown zodat dezelfde match niet voortdurend opnieuw als nieuwe actie verschijnt.

---

### Kijkers / Leads `/api/leads`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/leads` | Leads zoeken/filteren met paginering |
| `POST` | `/api/leads` | Lead aanmaken |
| `GET` | `/api/leads/[id]` | Leaddetail |
| `PATCH` | `/api/leads/[id]` | Lead bijwerken |
| `DELETE` | `/api/leads/[id]` | Lead verwijderen |
| `POST` | `/api/leads/bulk` | Bulkmutaties |
| `GET` | `/api/leads/export` | Export voor analyse of opvolging |
| `GET` | `/api/leads/stats` | Leadstatistieken |
| `GET` / `POST` | `/api/leads/[id]/routes` | Routehistorie per lead |
| `GET` / `POST` | `/api/leads/[id]/projecten` | Projectkoppelingen per lead |

Belangrijke filters: `status`, `source`, `prioriteit`, `tags`, `search`, `dateFrom`, `dateTo`, `sort`, `page` en `limit`.

---

### WhatsApp `/api/whatsapp`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/whatsapp/conversations` | Conversaties ophalen, standaard open gesprekken |
| `POST` | `/api/whatsapp/conversations` | Conversatie openen/upserten op telefoonnummer/JID |
| `GET` | `/api/whatsapp/conversations/[id]/messages` | Berichten bij een conversatie |
| `POST` | `/api/whatsapp/conversations/[id]/send` | Bericht verzenden via provider en lokaal opslaan |
| `POST` | `/api/whatsapp/conversations/[id]/close` | Conversatie sluiten |
| `POST` | `/api/webhooks/whatsapp` | Inkomende Evolution/WAHA events verwerken |

Het webhook-endpoint normaliseert telefoonnummers/JID's, zoekt of maakt een Mautic-contact op telefoonnummer en slaat `WaConversation` en `WaMessage` lokaal op. Providerinstellingen staan in de `WHATSAPP_*`, `EVOLUTION_*` en `WAHA_*` env vars; `WaProviderReceipt` verzoent de afwijkende bericht-ID's die WAHA in afleverbevestigingen teruggeeft.

---

### Realworks extensie en ingest

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` / `POST` | `/api/realworks-tasks` | Wachtrij voor terugschrijven naar Realworks relaties |
| `GET` / `PATCH` | `/api/realworks-tasks/[id]` | Claim/update een relatietaak |
| `GET` / `POST` | `/api/realworks-taxatie-tasks` | Wachtrij voor terugschrijven naar taxatierapporten |
| `GET` / `PATCH` | `/api/realworks-taxatie-tasks/[id]` | Claim/update een taxatietaak |
| `GET` / `POST` | `/api/realworks-woning-tasks` | Wachtrij voor terugschrijven naar woningen/objecten |
| `GET` / `PATCH` | `/api/realworks-woning-tasks/[id]` | Claim/update een woningtaak |
| `POST` | `/api/realworks-backup-captures` | Ontvang backup/discovery captures uit de browser-extensie |
| `POST` | `/api/realworks/object-mutations/ingest` | Verwerk objectmutaties uit Realworks mails/captures |
| `POST` | `/api/realworks/searchers/ingest` | Verwerk zoekprofielen en matches uit Realworks |
| `OPTIONS/POST/GET` | `/api/realworks-sync/events` | Synclogboek van de extensie: registreer en bekijk sync-events |
| `OPTIONS/POST/GET` | `/api/realworks-sync/quarantine` | Registreer en bekijk geblokkeerde/verdachte sync-pogingen |
| `PATCH` | `/api/realworks-sync/quarantine/[id]` | Beoordeel een quarantaine-item |
| `POST` | `/api/realworks/objects/enrich` | Verrijk `MarketObject`-records met extra brondata |
| `POST` | `/api/realworks/objects/cleanup` | Ruim verlopen marktobjecten op volgens `deleteAfter` |

De Chrome-extensie in `browserext/` onderschept Realworks-formulieren en XHR/fetch-verkeer. Lezen gaat naar n8n of direct naar het platform; schrijven werkt via wachtrijen die de extensie pollt vanuit een ingelogde Realworks-browsersessie. Voor woning write-back is het `_systemid` nodig, niet alleen de objectcode.

---

### Samenwerkingen `/api/hypotheekadviseurs`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` / `POST` | `/api/hypotheekadviseurs` | Adviseurs beheren |
| `GET` / `PATCH` / `DELETE` | `/api/hypotheekadviseurs/[id]` | Adviseurdetail bijwerken of verwijderen |
| `GET` | `/api/hypotheekadviseurs/[id]/stats` | Statistieken per adviseur |
| `GET` / `POST` | `/api/hypotheekadviseurs/[id]/vve-gesprekken` | VvE-gesprekken bij een adviseur |
| `GET` | `/api/hypotheekadviseurs/[id]/doorverwijzingen` | Doorverwijzingen per adviseur (periode, zoekterm, 25 per pagina) |
| `GET` / `PUT` | `/api/hypotheekadviseurs/[id]/emailadressen` | Extra partneradressen voor automatische mailherkenning |

#### Hypotheekdoorverwijzingen `/api/hypotheek-doorverwijzingen`

`HypotheekDoorverwijzing` is de bron voor de aantallen in Samenwerkingen. Deelnames zijn uniek per adviseur en lead; een gezin telt eenmaal met de eerste betrokkene als hoofdcontact. Registreren en corrigeren loopt altijd via `src/lib/hypotheek/service.ts`, dat contacthergebruik, deelnemers, verwijzing en legacy-samenvattingen onder één lock in dezelfde transactie schrijft.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `POST` | `/api/hypotheek-doorverwijzingen` | Verwijzing registreren: `adviseurId`, `contacten[]`, `datum` (`YYYY-MM-DD` of `null`), `notities` |
| `GET` / `PATCH` | `/api/hypotheek-doorverwijzingen/[id]` | Verwijzing bekijken of corrigeren, inclusief deelnemers en `hypotheekAfgesloten` |
| `GET` | `/api/hypotheek-doorverwijzingen/contacten` | Contacten zoeken om aan een verwijzing te koppelen |
| `GET` / `PATCH` | `/api/hypotheek-doorverwijzingen/instellingen` | Automatische mailherkenning aan/uit en toegestane afzenders |
| `POST` | `/api/hypotheek-doorverwijzingen/mail-events` | Mailgebeurtenis aanbieden vanuit de n8n mailworkflow; ondersteunt `dryRun` en `historical` |
| `GET` | `/api/hypotheek-doorverwijzingen/mail-events` | Controlelijst met mails die beoordeling nodig hebben |
| `PATCH` | `/api/hypotheek-doorverwijzingen/mail-events/[id]` | `action: register` of `ignore` voor één mailgebeurtenis |

Automatische registratie staat na migratie uit en wordt in Samenwerkingen ingeschakeld; inschakelen zet de starttijd op dat moment. De API bewaart alleen identificatie en een korte passage, geen volledige mail of bijlagen. Alleen exacte adressen en telefoonnummers tellen als contactbewijs; families en conflicten gaan naar de controlelijst. Zie `docs/hypotheek-doorverwijzingen.md`.

---

### Kennisbank `/api/kennis`

Semantische zoekindex over taxatiekennis. Bronnen worden in tekstfragmenten gesplitst, geëmbed en met herkomst en gezag (`authorityRank`) bewaard. Brontypen: `NORM`, `NWWI_INSTRUCTION`, `NWWI_UPDATE`, `INTERNAL_GUIDE`, `LITERATURE`, `VALIDATED_REPORT` en `DRAFT_REPORT`.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/kennis/sources` | Bronnen en statistieken (aantal bronnen, fragmenten, geëmbed) |
| `POST` | `/api/kennis/search` | Semantisch zoeken; optioneel filteren op brontype, locatie, woningtype en bouwjaar |
| `POST` | `/api/kennis/chat` | Vraag beantwoorden met AI op basis van de gevonden fragmenten, inclusief bronvermelding |
| `POST` | `/api/kennis/import` | 1 tot 100 bronnen importeren of bijwerken (`withEmbeddings` standaard `true`) |
| `GET` | `/api/kennis/health` | Controleert of de AI-gateway is geconfigureerd |

Authenticatie loopt via `knowledgeAccess`: een sessie, of de header `x-webhook-secret` met `RAG_INGEST_SECRET` (valt terug op `N8N_WEBHOOK_SECRET`). `/api/kennis/import` vereist daarbovenop de rol `manager` of `makelaar`.

Embeddings en antwoorden gaan via de AI-gateway (`RAG_GATEWAY_URL` + `RAG_GATEWAY_SECRET`, n8n-workflow `Taxatie Kennisbank AI Gateway`), met `text-embedding-3-small` op 1024 dimensies en `RAG_CHAT_MODEL` voor het antwoord. Tekst wordt vóór verzending gesaneerd (`src/lib/knowledge/sanitize.ts`). Eigen rapporten dienen als praktijkvoorbeeld; officiële instructies blijven leidend.

Dichtbijheid speelt mee in de ranking: adressen van gevalideerde rapporten worden gegeocodeerd, zodat referenties in de buurt zwaarder wegen. Validatie-updates komen binnen via `POST /api/integraties/nwwi/validation-event`.

---

### Nieuwsbrief `/api/nieuwsbrief`

Nieuwsbrieven worden in het platform samengesteld en daarna als e-mail in Mautic geëxporteerd; verzenden en segmenteren blijft in Mautic.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/nieuwsbrief/dashboard` | Abonnee-aantallen, segmenten en prestaties van eerdere nieuwsbrieven |
| `GET` / `POST` | `/api/nieuwsbrief/items` | Inbox met kandidaat-items (link, titel, omschrijving, categorie, doelgroep) |
| `PATCH` / `DELETE` | `/api/nieuwsbrief/items/[id]` | Item bijwerken of verwijderen |
| `GET` / `POST` | `/api/nieuwsbrief/issues` | Nieuwsbrief-edities beheren |
| `GET` / `PATCH` / `DELETE` | `/api/nieuwsbrief/issues/[id]` | Editie bekijken, bijwerken of verwijderen |
| `POST` | `/api/nieuwsbrief/issues/[id]/blocks` | Blok toevoegen aan een editie |
| `PATCH` / `DELETE` | `/api/nieuwsbrief/blocks/[id]` | Blok bijwerken, verplaatsen of verwijderen |
| `POST` | `/api/nieuwsbrief/issues/[id]/export-mautic` | Editie als Mautic-e-mail aanmaken; geeft `mauticEmailId` en de Mautic-URL terug |
| `GET` | `/api/nieuwsbrief/segments` | Mautic-segmenten ophalen |

Itemstatussen: `INBOX`, `GEPLAND`, `GEBRUIKT`, `GEARCHIVEERD`. Editiestatussen: `DRAFT`, `READY`, `EXPORTED`. Bloktypen: `HERO`, `TEXT`, `LINK_LIST`, `CTA`.

---

### Debiteuren en facturatie

Het platform koppelt projecten aan klanten in het externe debiteurensysteem en kan vanuit een project een factuur voorbereiden en aanmaken. Het factuurcontract staat in `docs/contracts/invoice-create-v1.md`.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/debiteuren/controle` | Centrale controle: projecten zonder koppeling, adreswaarschuwingen, verlopen of niet-gesynchroniseerde facturen, taxaties klaar om te factureren |
| `POST` | `/api/debiteuren/controle/warnings/[linkId]/review` | Markeer een adreswaarschuwing als gecontroleerd, met notitie en auditvelden |
| `GET` | `/api/debiteuren/login` | Gedeelde login (kortlevend HMAC-token) naar het debiteurensysteem, zichtbaar als externe link in de sidebar |
| `GET` | `/api/projecten/[id]/debiteuren/search` | Zoek een debiteurenklant om aan het project te koppelen |
| `GET` / `POST` / `DELETE` | `/api/projecten/[id]/debiteuren` | Koppeling bekijken, leggen of verwijderen, inclusief factuurstatussen |
| `POST` | `/api/projecten/[id]/debiteuren/invoice-preview` | Factuurregels voorbereiden voor taxatie, verkoop of aankoop |
| `POST` | `/api/projecten/[id]/debiteuren/invoice-create` | Factuur daadwerkelijk aanmaken; vereist expliciete bevestiging `FACTUUR` en is idempotent per project en factuurtype |

Lezen en schrijven gebruiken gescheiden geheimen (`DEBITEUREN_READ_API_TOKEN` en `DEBITEUREN_WRITE_API_TOKEN`); de gedeelde login heeft zijn eigen `DEBITEUREN_SSO_SECRET`. Factuurstatussen worden direct via `InvoiceReadV1` opgehaald en bewaard in `ProjectDebiteurenInvoice`.

---

### Persoonlijke afspraakbevestigingen

Voor bezichtigingen kan vooraf een persoonlijke bevestigingspagina met video worden gemaakt en via WhatsApp gedeeld. Doel is vertrouwen opbouwen, vragen laagdrempelig maken en tijdige annuleringen stimuleren. De volledige werkwijze staat in `docs/afspraakbevestigingen.md`.

Klantpagina: `https://www.devreemakelaardij.nl/afspraak/<token>` (WordPress-pagina rond de platform-route `/afspraak/[token]`).

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` / `POST` | `/api/agenda/[id]/appointment-confirmation` | Bevestiging ophalen of aanmaken bij een afspraak |
| `POST` | `/api/agenda/[id]/appointment-confirmation/video` | Video uploaden (MP4/MOV, max 80 MB); MOV en HDR worden naar webvriendelijke MP4 omgezet en posterframes gegenereerd |
| `POST` | `/api/agenda/[id]/appointment-confirmation/poster` | Kies welk gegenereerd posterframe wordt getoond (`index`) |
| `GET` | `/api/agenda/[id]/appointment-confirmation/poster/[index]` | Eén posterframe opvragen |
| `GET` | `/api/agenda/[id]/appointment-confirmation/preview` | Nieuwe tijdelijke previewlink (8 uur geldig, zonder tracking) |
| `POST` | `/api/agenda/[id]/appointment-confirmation/draft` | WhatsApp-concept klaarzetten in de digitale medewerker (`purpose: afspraak_link`) |
| `POST` | `/api/agenda/[id]/appointment-confirmation/send` | Bevestiging direct via WhatsApp versturen; opent of hergebruikt de conversatie |

Publieke endpoints (geen sessie, alleen geldig token):

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/public/afspraak/[token]` | Afspraakgegevens voor de klantpagina |
| `GET` | `/api/public/afspraak/[token]/video` | De persoonlijke video |
| `GET` | `/api/public/afspraak/[token]/poster` | Posterframe van de video |
| `GET` | `/api/public/afspraak/[token]/woning` | Woninggegevens bij de afspraak |
| `GET` | `/api/public/afspraak/[token]/calendar` | Agenda-item (ICS) |
| `POST` | `/api/public/afspraak/[token]/confirm` | Bevestiging registreren |
| `POST` | `/api/public/afspraak/[token]/cancel` | Annuleringsverzoek; mailt `info@devreemakelaardij.nl` en legt het signaal plus Mautic-tag vast |
| `POST` | `/api/public/afspraak/[token]/events` | View- en kijktijdregistratie |

Een geldige preview registreert geen tracking en slaat annuleringen niet op. Een verlopen of ongeldige preview toont alleen een melding en wordt nooit als actieve klantpagina geopend.

---

### PBX-opvang `/api/pbx`

Asterisk vangt gemiste en buiten-kantoortijd-oproepen op met een kort keuzemenu: toets 1 registreert een terugbelverzoek, toets 2 zet een WhatsApp-link naar het aanbod klaar. Het platform toont dit onder **Telefonie → PBX-opvang** en maakt er gewone taken van. Achtergrond en beperkingen staan in `docs/pbx-reception.md` en `docs/pbx-reception-validation.md`.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` / `PATCH` | `/api/pbx/config` | Openingstijden, sluitingsdagen en verzendmodus; de PBX haalt dit elke tien seconden op |
| `POST` | `/api/pbx/events` | Gesprekgebeurtenis van de syncdienst; verzoek, taak en outbox in één serialiseerbare transactie |
| `POST` | `/api/pbx/heartbeat` | Levensteken van de PBX-syncdienst |
| `GET` | `/api/pbx/requests` | Openstaande en afgehandelde opvangverzoeken |
| `PATCH` | `/api/pbx/requests/[id]` | Verzoek bijwerken, koppelen of als apart onderwerp splitsen |
| `POST` / `GET` | `/api/pbx/requests/[id]/recording` | Ingesproken bericht overdragen (SHA-256 gecontroleerd) en afspelen |
| `POST` | `/api/pbx/outbox/process` | Verwerk de wachtrij met klaargezette WhatsApp-serviceberichten |

De service-endpoints gebruiken `Authorization: Bearer <PBX_SERVICE_SECRET>` (minimaal 32 tekens, timing-safe vergeleken), niet de gewone `x-webhook-secret`. Herhaalde of vertraagde webhooks maken geen dubbele taak of bevestiging. Opnames staan in `PBX_RECORDING_DIR` en zijn niet publiek bereikbaar; afspelen vereist een ingelogde platformsessie.

WhatsApp staat standaard uit (`PBX_SEND_MODE=off`). `test` verzendt uitsluitend naar `PBX_TEST_NUMBERS`; alleen voor die nummers mag dezelfde bezichtigingsoproep herhaald een link opleveren, zodat de route volledig getest kan worden. `live` is onderdeel van de latere vrijgave.

---

### Taxatiebegeleiding `/api/taxaties`

Taxatiedossiers worden begeleid met een vaste checklist per fase (Contracteren, Rechercheren, Analyseren, Waarderen, Rapporteren & Archiveren) en automatische mailarchivering.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/taxaties/controle` | Checklist, gearchiveerde mails en taxatietaken bij een project (`?projectId=`) |
| `POST` | `/api/taxaties/mail-match` | Koppel een binnengekomen mail aan een taxatieproject: `matched`, `ambiguous` of `unmatched` |
| `POST` | `/api/taxaties/mail-archive-result` | Registreer het archiveringsresultaat per mail (`pending`, `archived`, `review_needed`, `failed`) |

Mails worden opgeslagen in `TaxatieMailArchive` en in de Nextcloud-submappen `1 Contracteren` t/m `5 Rapporteren & 6 Archiveren`. Een herkende bijlage kan een checklisttaak afronden (`complete_task`) of ter controle aanbieden (`review_task`). De n8n-workflows hiervoor zijn `Taxatie Mailarchivering` en `NWWI aanvraag taxatie`.

---

### Integraties `/api/integraties`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `POST` | `/api/integraties/nwwi/validation-event` | NWWI-validatiemelding vastleggen (`KnowledgeValidationEvent`) en de kennisbank bijwerken |
| `POST` | `/api/integraties/realworks/taxatie-save` | Opslaan van een taxatierapport in Realworks doorgeven aan het platform |

---

### Systeemcontrole `/api/system`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/system/health/sync` | Realworks-sync: events per 24 uur, quarantaine per reden, schrijfwachtrijen en recente gebeurtenissen |
| `GET` | `/api/system/health/realworks-mutations` | Verwerking van objectmutaties en de laatste ingest-runs |
| `GET` | `/api/system/health/pbx` | Laatste heartbeat, openstaande outbox en de actieve verzendmodus |
| `GET` | `/api/system/data-quality/contacts` | Datakwaliteitssignalen op contactgegevens |
| `GET` | `/api/system/build-info` | Draaiende revisie: `APP_COMMIT_SHA`, `APP_IMAGE_TAG` en `APP_BUILD_TIME` |

Gebruik `/api/system/build-info` om na een deploy te controleren welke image daadwerkelijk live is.

---

### Advertentie-attributie `/api/ads`

De website registreert touchpoints zodat telefonische en persoonlijke afspraken als offline conversie terug te koppelen zijn aan Google Ads.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `POST` | `/api/public/ads-touchpoints` | Publiek (CORS, `OPTIONS` ondersteund): registreer één touchpoint vanaf de website |
| `GET` | `/api/ads/offline-conversions/export` | CSV-export voor Google Ads |

Toegestane `eventType`-waarden: `landing`, `planner_opened`, `calendly_widget_loaded`, `calendly_time_selected`, `calendly_scheduled`, `phone_click`, `whatsapp_click` en `email_click`. Per touchpoint worden `gclid`/`gbraid`/`wbraid`, UTM-velden, pagina, referrer, consentstatus en een gehasht IP bewaard; `dedupeKey` voorkomt dubbele registraties.

Exportparameters: `from`, `to`, `format=import|review` en `markExported=1`. De responseheaders `X-Uploadable-Rows`, `X-Reviewed-Rows` en `X-Export-Batch-Id` beschrijven de batch. Markeer pas als geëxporteerd nadat de upload in Google Ads is gelukt.

---

### Marktdata `/api/public/market-stats`

Publiek endpoint — **geen authenticatie vereist**. Geeft geaggregeerde marktcijfers voor gebruik op de website.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/public/market-stats?city=Spijkenisse` | Aantal actieve objecten van collega-makelaars en het aantal makelaars in die plaats |

De cijfers komen uit `MarketObject`, gevoed door de Realworks-mutatielijst. Eigen objecten worden uitgesloten. Data ouder dan 48 uur wordt als verouderd gemarkeerd, zodat de website niets toont bij een haperende sync.

---

### Feedback `/api/feedback`

Medewerkers melden vanuit elke pagina een probleem, verbetering of idee via de feedbackknop. De huidige URL, het pad en browserinformatie worden automatisch meegestuurd.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/feedback` | Meldingen ophalen met tellingen per status (`?status=` of `all`) |
| `POST` | `/api/feedback` | Melding aanmaken: `kind` (`probleem` \| `verbetering` \| `idee`), `message`, optioneel `title` en `expected` |
| `PATCH` | `/api/feedback/[id]` | Status, prioriteit en interne notities bijwerken |

Statussen: `open`, `in_behandeling`, `opgelost`, `afgewezen`. Prioriteiten: `laag`, `normaal`, `hoog`, `urgent`.

---

### Instellingen `/api/instellingen`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/instellingen` | Alle `AppSetting`-rijen als key-value object |
| `PATCH` | `/api/instellingen` | Eén instelling (`{ key, value }`), een batch (`{ settings: [...] }`) of een object met key-value paren |

Bekende sleutels zijn onder meer `bezichtiging_followup` (venster, caps, template, rcode-tracking, aan/uit) en `bezichtiging_followup_last_run` (rapportage van de laatste automatische run).

---

### Facebook Triggers `/api/facebook-triggers`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/facebook-triggers` | Triggers beheren in de interface |
| `POST` | `/api/facebook-triggers` | Trigger aanmaken of n8n-lookup doen op `post_id` |
| `PATCH` | `/api/facebook-triggers/[id]` | Trigger bijwerken |
| `DELETE` | `/api/facebook-triggers/[id]` | Trigger verwijderen |

De n8n Facebook DM workflow kan op basis van `post_id` de juiste keyword- en DM-tekst ophalen.

---

### WordPress `/api/wordpress`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `GET` | `/api/wordpress/woning?realworksId=SE12345` | Haal de specifieke woningpagina en ACF-data op via Realworks ID |

Gebruik dit endpoint voor exacte woninglinks in AI-belkaarten, WhatsApp-herinneringen en follow-up. Voeg bij klantlinks waar mogelijk `rcode=<agrcode>` toe, zodat Mautic/WordPress tracking het contact kan herkennen.

---

### Buurtdata `/api/buurtdata`

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `POST` | `/api/buurtdata` | Proxy naar n8n webhook — haalt wijkdata op via postcode + huisnummer |

#### `POST /api/buurtdata` — Body

| Veld | Vereist | Omschrijving |
|------|---------|--------------|
| `postcode` | ✅ | Postcode (wordt genormaliseerd: spaties verwijderd, hoofdletters) |
| `huisnummer` | ✅ | Huisnummer (integer) |
| `huisletter` | | Optionele huisletter |
| `huisnummer_toevoeging` | | Optionele toevoeging |

De response bevat een uitgebreid JSON-object met onder andere: BAG-gegevens (oppervlakte, bouwjaar, gebruiksdoel), leefbaarheidscore, bevolkingsopbouw, woningmarktdata, inkomen, bereikbaarheid, klimaatdata, geluidsbelasting en luchtkwaliteit. Als `FRIDU_RADAR_API_KEY` is ingesteld, bevat de response daarnaast optioneel een `radar`-blok met compacte omgevingssignalen en een link naar het volledige Fridu Radar-rapport. Timeout voor buurtdata: 30 seconden; Radar-verrijking heeft een eigen korte timeout.

De buurtdata pagina (`/buurtdata`) toont deze data als een printbaar rapport geschikt om met klanten te delen.

---

### Buurtdata Lead Generator `/api/public/buurtdata`

Publiek endpoint — **geen authenticatie vereist**. Bedoeld voor de WordPress-widget en directe bezoekers.

| Methode | Endpoint | Omschrijving |
|---------|----------|--------------|
| `POST` | `/api/public/buurtdata` | Haal buurtdata op én registreer de bezoeker als Mautic-lead |

#### `POST /api/public/buurtdata` — Body

| Veld | Vereist | Omschrijving |
|------|---------|--------------|
| `postcode` | ✅ | Postcode (bijv. `1234AB`) |
| `huisnummer` | ✅ | Huisnummer (integer ≥ 1) |
| `naam` | ✅ | Volledige naam van de bezoeker |
| `email` | ✅ | E-mailadres (wordt gevalideerd op formaat) |
| `huisletter` | | Optionele huisletter |
| `huisnummer_toevoeging` | | Optionele toevoeging |
| `telefoon` | | Telefoonnummer |
| `woningType` | | `huidig` \| `potentieel` \| `anders` — voor welk type woning het rapport wordt aangevraagd |

De response is identiek aan `/api/buurtdata`. Fridu Radar-verrijking en Mautic-lead aanmaken zijn **niet-blokkerend**: als een koppeling wegvalt, krijgt de bezoeker nog steeds zijn rapport.

#### Mautic-koppeling

Bij elk verzoek wordt het contact gezocht op e-mailadres en aangemaakt of bijgewerkt:

| Actie | Omschrijving |
|-------|--------------|
| Aanmaken of bijwerken | `firstname`, `lastname`, `email`, `phone` |
| `kijker_lead_herkomst` | Ingesteld op `website-buurtdata` |
| `kijker_eigen_woning` | `1` bij `woningType=huidig`, `0` bij `potentieel`, leeg bij `anders` |
| Tags | Altijd `buurtdata-lead` + één segment-tag (zie tabel hieronder) |
| Notitie | `Buurtrapport aangevraagd voor: [adres] ([woningtype])` |

**Segment-tags op basis van woningtype:**

| `woningType` | Tag | Betekenis |
|---|---|---|
| `huidig` | `buurtdata-eigen-woning` | Huidige eigenaar — potentieel verkoper |
| `potentieel` | `buurtdata-potentieel-koper` | Oriënteert zich op aankoop |
| `anders` | `buurtdata-overig` | Overige interesse |

---

### Publieke pagina `/buurtdata-rapport`

URL (na deployment): `https://platform.devreemakelaardij.nl/buurtdata-rapport`

Driestappe flow voor bezoekers:

1. **Adres** — postcode + huisnummer (+ optioneel huisletter / toevoeging)
2. **Gegevens** — keuze woningtype (visuele kaarten) + naam, e-mail, telefoon, toestemmingscheckbox (AVG)
3. **Rapport** — volledig buurtrapport direct zichtbaar + bevestiging per e-mail

De pagina stuurt zijn hoogte via `postMessage` naar de parent voor automatische iframe-resize.

---

### WordPress shortcode plugin

**Bestand:** `wordpress/buurtdata-widget/buurtdata-widget.php`

#### Installatie

1. Kopieer de map `wordpress/buurtdata-widget/` naar `wp-content/plugins/` op de WordPress-server
2. Activeer de plugin via **Plugins → Geïnstalleerde plugins** in het WordPress-dashboard
3. Stel de platform-URL in `wp-config.php` in:

```php
define( 'DEVREE_PLATFORM_URL', 'https://platform.devreemakelaardij.nl' );
```

> Zonder deze definitie valt de plugin terug op `https://platform.devreemakelaardij.nl` als standaard.

#### Shortcode gebruiken

Plak de shortcode in elke pagina, post of widget:

```
[buurtdata_rapport]
```

Met aangepaste minimale hoogte (standaard 800 px):

```
[buurtdata_rapport hoogte="1000"]
```

De iframe past zijn hoogte automatisch aan op basis van de inhoud (via `postMessage`). De opgegeven `hoogte` is de beginhoogte — zodra de pagina volledig geladen en ingevuld is, wordt de hoogte automatisch bijgesteld.

#### iframe-headers (Next.js)

De header `X-Frame-Options: ALLOWALL` en `Content-Security-Policy: frame-ancestors *` zijn al geconfigureerd in `next.config.ts` voor het pad `/buurtdata-rapport`. Geen extra serverinstelling nodig.

---

---

### Realiteitscan (geen API)

De realiteitscan draait volledig in de app zonder opslag. Een Realworks "Overzicht"-export (`.xls`) wordt via een server action met `xlsx` gelezen en direct in het geheugen geanalyseerd; er gaat niets naar de database of naar een externe dienst.

Het dashboard toont, filterbaar op budget, plaats, soort (woonhuis/appartement), status, energielabel, kamers, woonoppervlak en perceel:

- verdeling per prijsklasse, soort en energielabel;
- prijsinzicht met vraagprijs versus transactieprijs en prijs per m²;
- concessie-inzicht: wat een koper binnen het budget moet inleveren;
- een resultatentabel met de onderliggende woningen.

Gebruik dit om verwachtingen van verkopers en kopers te toetsen aan wat de markt werkelijk laat zien.

---

## n8n Workflows

Alle workflows staan als importeerbare JSON in de `n8n/` map. Gebruik het `Mautic account` credential (OAuth2, ID `cM1cWckWqxTr8y3V`).

| Bestand | Webhook path | Omschrijving |
|---------|-------------|--------------|
| `Realworks → Mautic Contact Sync.json` | `realworks-sync` | Contactpersoon opslaan in Realworks → upsert in Mautic |
| `Realworks Contact Sync.branch.json` | — | Extra tak op de contactsync |
| `Realworks Agenda Sync.json` | `realworks-agenda-sync` | Agendadag ophalen in Realworks → opslaan in `AgendaAfspraak` |
| `Realworks Lead Response → Mautic Kwalificatie.json` | `realworks-lead-response` | Bezichtigingsreactie opslaan → kijker-kwalificatievelden bijwerken in Mautic (of nieuw contact aanmaken) |
| `Realworks Mutatielijst → Platform Kansen.json` | — | Objectmutaties inlezen voor de kansenmodule en `MarketObject` |
| `Bezichtiging Follow-up Concepten.json` | — | Elk uur WhatsApp-concepten klaarzetten voor bezichtigingen van 24-48 uur geleden |
| `Cheatsheet Bezichtiging.json` / `Cheatsheet OCR Verwerking.json` | — | Bezichtigingscheatsheet genereren via Gotenberg/Nextcloud en OCR-resultaten verwerken |
| `AI Belassistent Start Caller.workflow.json` | — | Belkaart doorzetten naar de PBX bridge |
| `AI Belassistent Info Email.workflow.json` | — | Interne info-mail naar `info@`; accepteert ook generieke `subject` + `html` payloads |
| `AI Belassistent - caller contract.md` | — | Contract tussen platform, n8n en PBX bridge |
| `Kansen Concept → Platform.json` | — | Conceptresultaten vanuit kansenmodule terugschrijven naar het platform |
| `Taxatie Kennisbank AI Gateway.workflow.json` | — | AI-gateway voor embeddings en antwoorden van de kennisbank |
| `Taxatie Mailarchivering.workflow.json` | — | Taxatiemails matchen, archiveren en checklisttaken bijwerken |
| `NWWI aanvraag taxatie.workflow.json` | — | NWWI-taxatieaanvraag verwerken |
| `Object info naar database.workflow.json` | — | Objectinformatie wegschrijven naar de platformdatabase |
| `Wordpress ai woningen aanvullen.workflow.json` | `woning-ai-aanvullen-platform` | Woningteksten op de website met AI aanvullen |
| `Mautic Config Ensure.json` | — | Controleert of de benodigde Mautic-velden en -segmenten bestaan |
| `Workflow 1 Email Filter.workflow.json` | — | IMAP-mailfilter; bevat de tak voor hypotheekdoorverwijzingen |
| `hypotheek-doorverwijzing-node.json` | — | Losse node/tak om op de live mailworkflow te patchen (niet de hele workflow vervangen) |
| `realworks-backup-capture` | `realworks-backup-capture` | Optionele verwerking van backup/discovery captures uit de browser-extensie |
| `n8n-email-verwerking.workflow.json` | — | Email-afhandeling |
| `n8n-facebook-dm-trigger.workflow.json` | — | Facebook DM verwerking |

> Na import: workflow opnieuw activeren (n8n zet imports standaard uit), n8n herstarten als de CLI meldt dat wijzigingen anders niet actief worden, en controleren of de mapping in de geëxporteerde workflow terug te vinden is.

### Lead Response workflow (gedetailleerd)

```
Webhook POST /realworks-lead-response
  → Code: extraheer email, naam, tel, kwalificatie + map naar Mautic velden
  → Mautic getAll: zoek op email
  → Code: gevonden? + contactId doorgeven
  → IF gevonden?
      ✓ Update: realworks_code, kijker_*, contact_type_bezichtiger  → 200
      ✗ Create: voornaam, achternaam, email, mobile + alle velden    → 201
```

---

## Database schema (relevante modellen)

### Task

| Veld | Type | Omschrijving |
|------|------|--------------|
| `totalTimeSpent` | `Int` | Totale geregistreerde tijd in seconden (afgesloten sessies) |
| `timerStartedAt` | `DateTime?` | Start van de lopende timersessie, `null` als gestopt |
| `completedAt` | `DateTime?` | Tijdstip van afronden (automatisch ingesteld) |

### TimeEntry

Elke timersessie per taak wordt opgeslagen als een aparte `TimeEntry`.

| Veld | Type | Omschrijving |
|------|------|--------------|
| `taskId` | `String` | Verwijzing naar de taak |
| `startedAt` | `DateTime` | Start van de sessie |
| `stoppedAt` | `DateTime?` | Einde van de sessie (`null` als nog lopend) |
| `duration` | `Int` | Duur in seconden (0 als nog lopend) |

### ProjectContact

Koppelt meerdere Mautic contacten aan een project. Vervangt de legacy `contactName` / `contactPhone` / `contactEmail` velden.

| Veld | Type | Omschrijving |
|------|------|--------------|
| `projectId` | `String` | Verwijzing naar het project |
| `mauticContactId` | `Int` | Mautic contact ID |
| `role` | `String` | Rol van het contact, bijv. `opdrachtgever`, `partner` |
| `label` | `String?` | Optioneel vrij label |
| `addedBy` | `String?` | E-mail van de medewerker die het contact heeft gekoppeld |

Unieke constraint op `(projectId, mauticContactId)`.

### MauticEvent

Lokale opslag van Mautic activiteit voor contactpanels, kansen en follow-up drafts.

| Veld | Type | Omschrijving |
|------|------|--------------|
| `mauticContactId` | `Int` | Mautic contact ID |
| `eventType` | `String` | Bijvoorbeeld `email.click`, `email.open` of `page.hit` |
| `emailName` | `String?` | Naam van de e-mailcampagne |
| `clickedUrl` | `String?` | Aangeklikte URL (bij `email.click`) |
| `occurredAt` | `DateTime` | Tijdstip van het event |

---

### FollowUpDraft

Conceptopvolging voor de digitale medewerker en handmatige afspraakherinneringen. Statussen zijn o.a. `draft`, `approved`, `sent`, `failed` en `rejected`. Oude verzonden/afgewezen drafts blijven bewaard, maar worden standaard niet getoond in de digitale medewerker.

### RealworksTask / RealworksTaxatieTask / RealworksWoningTask

Wachtrijen waarmee n8n of het platform schrijftaken klaarzetten voor de browser-extensie. De extensie claimt taken atomisch en voert ze uit in een actieve Realworks-sessie. Statussen: `pending`, `processing`, `done`, `failed`.

### RealworksObjectMutation / RealworksSearcher / RealworksSearchResult / ActionOpportunity

Datamodel voor de kansenmodule. Objectmutaties en zoekprofielen worden ingelezen vanuit Realworks, gekoppeld aan matches en omgezet naar `ActionOpportunity` records voor opvolging.

### Lead / LeadRoute / LeadProject / HypotheekAdviseur / VveGesprek

Datamodel voor de Kijkers- en Samenwerkingen-modules. Leads kunnen routes, projectkoppelingen, adviseurkoppelingen, prioriteit en tags krijgen.

### WaConversation / WaMessage

Lokale WhatsApp-inbox. Inkomende provider-events worden opgeslagen als conversaties en berichten, met optionele koppeling aan Mautic-contacten.

### AgendaAfspraak

Lokale opslag van Realworks agenda-afspraken. `agrcode` koppelt naar Realworks/Mautic-contact, `agobjcode` koppelt naar woning/project en `mauticContactId`/`projectId` worden gevuld via enrichment.

### ProjectProposal / ProjectProposalEvent

Voorstellinks per project met token, status, vervaldatum en de ingevulde keuzes. `ProjectProposalEvent` legt views, sessies en actieve kijktijd vast; `?preview=1` registreert niets. Bij een wissel van projecttype worden openstaande links automatisch ingetrokken.

### ProjectDebiteurenLink / ProjectDebiteurenInvoice

Koppeling van een project aan een klant in het debiteurensysteem, inclusief adreswaarschuwingen en hun beoordeling, plus de vanuit het platform aangemaakte facturen met status, betaaldatum, verlopenstatus en laatste sync.

### AppointmentConfirmation / AppointmentConfirmationEvent

Persoonlijke afspraakbevestiging per agenda-afspraak: token, videobestand, posterframes, status (onder meer `cancel_requested`) en de gebeurtenissen van de klantpagina.

### PbxRequest / PbxEvent / PbxOutbox

Opvangverzoeken uit het PBX-keuzemenu, de ruwe gebeurtenissen van de syncdienst en de wachtrij met klaargezette WhatsApp-serviceberichten. `PbxOutbox` respecteert `PBX_SEND_MODE` en `PBX_TEST_NUMBERS`.

### KnowledgeSource / KnowledgeChunk / KnowledgeAuditEvent / KnowledgeValidationEvent

Kennisbank: bronnen met herkomst, gezag en optionele geocodering, hun tekstfragmenten met embedding, een auditspoor en de binnengekomen NWWI-validatiemeldingen.

### NewsletterItem / NewsletterIssue / NewsletterBlock

Nieuwsbrief-inbox, edities en blokken. Statussen en bloktypen staan als enums in het schema (`NewsletterItemStatus`, `NewsletterIssueStatus`, `NewsletterBlockType`).

### HypotheekDoorverwijzing / HypotheekDeelname / HypotheekAdviseurEmail / HypotheekMailEvent / HypotheekInstelling

Datamodel voor hypotheekdoorverwijzingen: verwijzing per adviseur, unieke deelnames per lead, extra partneradressen, verwerkte mailgebeurtenissen en de instellingenrij die tevens als registratiesluis dient.

### MarketObject / MarketObjectSource / MarketObjectEnrichment / MarketObjectTombstone

Marktbeeld uit Realworks-objectmutaties van collega-makelaars, met bronregistratie, verrijkingen, `deleteAfter` voor opschoning en tombstones voor verwijderde objecten. Voedt `/api/public/market-stats`.

### AdsTouchpoint

Advertentietouchpoints van de website met `gclid`/`gbraid`/`wbraid`, UTM-velden, consentstatus en gehasht IP. `dedupeKey` is uniek; `exportedAt` en `exportBatchId` houden bij wat al naar Google Ads is geëxporteerd.

### TaxatieMailArchive

Gearchiveerde taxatiemails per project met matchstatus, doelmap in Nextcloud en archiveringsresultaat.

### RealworksSyncEvent / RealworksSyncQuarantine / RealworksBackupCapture

Logboek en veiligheidsklep van de browser-extensie: geregistreerde sync-events, geblokkeerde of verdachte pogingen ter beoordeling, en backup/discovery captures. Zichtbaar in Systeemcontrole.

### PlatformFeedback

Meldingen van medewerkers met soort, status, prioriteit, pagina-URL, browserinformatie en interne notities.

### AppSetting

Key-value platforminstellingen, onder meer `bezichtiging_followup` en `bezichtiging_followup_last_run`.

### WaProviderReceipt

Verzoent de afwijkende bericht-ID's die WAHA in afleverbevestigingen teruggeeft met de lokaal opgeslagen `WaMessage`.

---

**SQL voor handmatige migraties (tijdregistratie):**
```sql
ALTER TABLE tasks ADD COLUMN timerStartedAt DATETIME NULL;
ALTER TABLE tasks ADD COLUMN totalTimeSpent INT NOT NULL DEFAULT 0;

CREATE TABLE time_entries (
  id VARCHAR(191) NOT NULL,
  taskId VARCHAR(191) NOT NULL,
  startedAt DATETIME(3) NOT NULL,
  stoppedAt DATETIME(3) NULL,
  duration INT NOT NULL DEFAULT 0,
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  INDEX time_entries_taskId_idx (taskId),
  CONSTRAINT time_entries_taskId_fkey FOREIGN KEY (taskId) REFERENCES tasks(id) ON DELETE CASCADE
);
```

---

## Omgevingsvariabelen

| Variabele | Omschrijving |
|-----------|--------------|
| `DATABASE_URL` | MySQL connectiestring voor Prisma |
| `NEXTAUTH_SECRET` | Secret voor NextAuth.js sessieversleuteling |
| `NEXTAUTH_URL` | Publieke URL van de applicatie |
| `N8N_WEBHOOK_SECRET` | Gedeeld geheim voor webhook authenticatie (`x-webhook-secret` header) |
| `MAUTIC_URL` | Basis-URL van de Mautic instantie |
| `MAUTIC_CLIENT_ID` | Mautic OAuth2 client ID |
| `MAUTIC_CLIENT_SECRET` | Mautic OAuth2 client secret |
| `NEXT_PUBLIC_MAUTIC_URL` | Publieke Mautic URL (voor frontend links naar contactpagina's) |
| `NEXT_PUBLIC_PLATFORM_URL` | Publieke URL van dit platform — gebruikt in de WordPress shortcode plugin als `iframe src` (bijv. `https://platform.devreemakelaardij.nl`) |
| `CALL_NOTE_WEBHOOK_URL` | Optionele webhook URL die wordt aangeroepen bij het opslaan van een gespreksnotitie |
| `NEXT_PUBLIC_DEBITEUREN_URL` | Externe link naar het debiteuren/facturatie systeem (zichtbaar in sidebar) |
| `DEBITEUREN_API_URL` | Server-side basis-URL van debiteuren voor de interne facturatie API |
| `DEBITEUREN_READ_API_TOKEN` | Afzonderlijk geheim voor read-only requests naar de debiteuren-API |
| `DEBITEUREN_WRITE_API_TOKEN` | Afzonderlijk geheim voor schrijfacties naar de debiteuren-API, zoals Mautic-klantkoppeling en factuurpreview/-aanmaak |
| `DEBITEUREN_SSO_SECRET` | Afzonderlijk HMAC-geheim voor korte shared-login tokens |
| `N8N_URL` | Basis-URL voor n8n webhooks, gebruikt als fallback door sommige integraties |
| `AI_CALL_START_WEBHOOK_URL` | n8n start-webhook voor digitale medewerker calls |
| `AI_INFO_EMAIL_WEBHOOK_URL` | n8n webhook voor interne info-mail na AI-callresultaat |
| `WHATSAPP_PROVIDER` | WhatsApp provider, bijvoorbeeld `evolution` |
| `WHATSAPP_WEBHOOK_SECRET` / `EVOLUTION_WEBHOOK_SECRET` | Secret voor inkomende WhatsApp provider-webhooks |
| `EVOLUTION_API_URL` / `EVOLUTION_API_KEY` / `EVOLUTION_INSTANCE` | Evolution API-configuratie voor WhatsApp-verzending en ontvangst |
| `N8N_WEBHOOK_WHATSAPP_SUMMARY_URL` | Optionele n8n webhook voor WhatsApp-samenvattingen |
| `REALWORKS_BACKUP_CAPTURE_WEBHOOK_URL` | Optionele n8n forward-url voor Realworks backup/discovery captures |
| `GOTENBERG_URL` | HTML-naar-PDF service voor agenda-cheatsheets |
| `NEXTCLOUD_URL` / `NEXTCLOUD_USER` / `NEXTCLOUD_APP_PASSWORD` / `NEXTCLOUD_BASE_PATH` | Nextcloud-opslag voor gegenereerde cheatsheets |
| `FRIDU_RADAR_API_URL` / `FRIDU_RADAR_API_KEY` / `FRIDU_RADAR_TIMEOUT_MS` | Optionele Fridu Radar-verrijking voor buurtdata |
| `PLATFORM_BASE_URL` | Publieke basis-URL die het platform in uitgaande links en notificaties gebruikt |
| `PLATFORM_INTERNAL_URL` | Interne basis-URL voor server-to-server calls binnen de stack |
| `PROPOSAL_PUBLIC_BASE_URL` | Basis-URL voor publieke voorstellinks (`/voorstel/[token]`) |
| `APP_COMMIT_SHA` / `APP_IMAGE_TAG` / `APP_BUILD_TIME` | Build-informatie die `/api/system/build-info` teruggeeft |
| `MAUTIC_WEBHOOK_SECRET` | Apart geheim voor de Mautic events-webhook (valt terug op `N8N_WEBHOOK_SECRET`) |
| `WP_API_USER` / `WP_API_PASSWORD` | WordPress REST-credentials voor het ophalen van woningpagina's en ACF-data |
| `KANSEN_DRAFT_WEBHOOK_URL` | n8n webhook die een conceptactie maakt voor een kans |
| `CHEATSHEET_WEBHOOK_URL` | n8n webhook voor de bezichtigingscheatsheet |
| `DOCUMENSO_URL` / `DOCUMENSO_API_URL` / `DOCUMENSO_API_TOKEN` | Documenso-instantie en API-toegang |
| `DOCUMENSO_TEAM_SLUG` | Teamslug voor team-scoped documentlinks (`/t/<slug>/documents/[id]/edit`) |
| `DOCUMENSO_REDIRECT_URL` | Redirect na ondertekenen |
| `DOCUMENSO_WEBHOOK_SECRET` | Geheim voor `/api/webhooks/documenso` (valt terug op `N8N_WEBHOOK_SECRET`) |
| `DOCUMENSO_OTD_ATTACHMENT_ITEM_IDS` | Vaste bijlage-items voor de verkoop-OTD |
| `DOCUMENSO_OTD_AANKOOP_ATTACHMENT_ITEM_IDS` | Vaste bijlage-items voor de aankoop-OTD (ACV + Aankoopvoorwaarden 2026) |
| `DOCUMENSO_OTD_ATTACHMENT_URLS` | Alternatieve bijlage-URL's wanneer geen item-ID beschikbaar is |
| `DOCUMENSO_ATTACHMENT_PUBLIC_BASE_URL` | Publieke basis-URL voor `/api/public/documenso/otd-attachment/[itemId]`, zodat klanten geen interne URL zien |
| `APPOINTMENT_PUBLIC_BASE_URL` | Publieke basis-URL voor afspraakbevestigingen (`/afspraak/[token]`) |
| `APPOINTMENT_VIDEO_UPLOAD_DIR` | Opslagmap voor geüploade bevestigingsvideo's |
| `APPOINTMENT_WHATSAPP_NUMBER` | Afzendernummer voor afspraakbevestigingen via WhatsApp |
| `WAHA_API_URL` / `WAHA_API_KEY` / `WAHA_SESSION` | WAHA-configuratie voor WhatsApp-verzending |
| `WHATSAPP_WEBHOOK_DEBUG` | Extra logging op de inkomende WhatsApp-webhook |
| `PBX_SERVICE_SECRET` | Bearer-geheim (min. 32 tekens) voor de PBX-service-endpoints |
| `PBX_SEND_MODE` | `off` (standaard), `test` of `live` voor PBX-serviceberichten via WhatsApp |
| `PBX_TEST_NUMBERS` | Toegestane testnummers wanneer `PBX_SEND_MODE=test` |
| `PBX_RECORDING_DIR` | Opslagmap voor ingesproken berichten uit de PBX-opvang |
| `RAG_GATEWAY_URL` / `RAG_GATEWAY_SECRET` | AI-gateway voor embeddings en antwoorden van de kennisbank |
| `RAG_CHAT_MODEL` | Model voor kennisbank-antwoorden (standaard `gpt-5-mini`) |
| `RAG_INGEST_SECRET` | Geheim voor kennisbank-import via `x-webhook-secret` (valt terug op `N8N_WEBHOOK_SECRET`) |
| `HYPOTHEEK_INTEGRATION` | Zet op `1` om de optionele hypotheek-database-integratietest te draaien; vereist een aparte `DATABASE_URL` |

---

## Development

```bash
npm install
npm run db:push
npm run db:seed
npm run dev
```

Node 24 is vereist (`engines` in `package.json`); CI draait op dezelfde versie.

### Testen

| Commando | Wat het doet |
|----------|--------------|
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node test runner over `src/**/*.test.ts` |
| `npm run verify` | Lint + typecheck + tests; dit is de standaardcontrole vóór een deploy |

Aandachtspunten:

- Draai bij platformwijzigingen minimaal `npm run typecheck` en de tests van de geraakte module, bijvoorbeeld `npm test -- src/lib/otd.test.ts`.
- Controleer bij publieke voorstel- en afspraakwijzigingen ook de server-side HTML op de belangrijke klantteksten.
- De hypotheek-integratietest wordt standaard overgeslagen en draait alleen met `HYPOTHEEK_INTEGRATION=1` tegen een database die uitsluitend voor die test is ingericht.

## Deployment

Push naar `main` triggert GitHub Actions: build met Docker Buildx en push naar GHCR met tags `latest` en korte commit-sha. De live server draait image `ghcr.io/mdevree/devree-platform:<sha>` vanuit `/home/DeVreeMakelaardij/stacks/devree-platform`.

Belangrijke productiepunten:

- Het platform luistert op poort `3100`; de live compose gebruikt `network_mode: host`.
- Server gebruikt `docker-compose` v1, niet `docker compose`.
- De server trekt niet altijd automatisch de nieuwste image. Controleer na een push welke sha live draait en deploy expliciet als app-code moet veranderen.
- Snelle healthcheck: `curl -I http://127.0.0.1:3100/digitale-medewerker` hoort een `307` naar `/login` te geven. Legacy `/ai-belassistent` redirectt naar deze route.
- Bekende compose v1 bug bij sommige GHCR images: `KeyError: 'ContainerConfig'`. Workaround: verwijder alleen de oude `devree-platform` container en start daarna `docker-compose up -d --no-deps devree-platform`.
- De GitHub Actions workflow negeert cache-export fouten (`ignore-error=true`) en retryt GHCR login, omdat tijdelijke GitHub/GHCR timeouts eerder rode runs gaven terwijl de image soms wel gepusht was.

> **Let op:** database migraties worden handmatig uitgevoerd via SQL of `npx prisma db push`. De container draait geen automatische migraties bij opstarten.
