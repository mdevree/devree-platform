import { CHECK } from "./zoekerProtocol";
import { matchesSearcherFlag } from "./searcherComparison";
import { prisma } from "./prisma";
import { getContactFull } from "./mautic";
import {
  regels,
  locaties,
  record,
  controle,
  koppelControle,
  checkProfiel,
} from "./zoekerControle";
import { SWEEP_INTERVAL, type SweepLease } from "./searcherSweepLease";

export type ZoekRegel = {
  id: string;
  naam: string;
  soort: "Koop" | "Huur" | "Onbekend";
  status: "Lopend" | "Wachtend" | "Gereed" | "Geannuleerd" | "Overig";
  minimum: number | null;
  maximum: number | null;
  plaatsen: string[];
  bijgewerkt: string;
  controles: string[];
  verzonden: number;
  bekeken: number;
  favoriet: number;
};
export type ZoekOverzicht = {
  regels: ZoekRegel[];
  laatsteRonde: string | null;
  bezig: boolean;
  peildatum: string;
};
export type ZoekDetail = {
  id: string;
  controles: string[];
  actie: string;
  eisen: string[];
  wensen: string[];
  aanvullingen: string[];
  toelichting: string | null;
  broncontrole: string;
  resultaten: {
    adres: string;
    prijs: number | null;
    verzonden: string | null;
    bekeken: string | null;
    favoriet: boolean;
  }[];
};

const actief = ["LOPEND", "WACHT", "ACTIVE", "WAITING"];
function versie(s: { id: string; updatedAt: Date }) {
  return s.id + "." + s.updatedAt.getTime();
}
async function bron() {
  const review = await prisma.appSetting.findMany({
    where: { key: { startsWith: CHECK } },
    select: { key: true },
  });
  const job = await prisma.appSetting.findUnique({
    where: { key: "realworks_searchers_sweep_43746" },
    select: { value: true },
  });
  const v = record(job?.value) as SweepLease;
  return {
    handmatig: new Set([...(v.reviewIds ?? []), ...(v.lastReviewIds ?? [])]),
    issues: new Set(review.map((r) => r.key.slice(CHECK.length))),
    known: v.lastActiveIds ?? (Array.isArray(v.knownIds) ? v.knownIds : null),
    laatsteRonde:
      typeof v.nextRunAt === "number" && v.nextRunAt > SWEEP_INTERVAL
        ? new Date(v.nextRunAt - SWEEP_INTERVAL).toISOString()
        : null,
    bezig: !!v.state || !!(v.expiresAt && v.expiresAt > Date.now()),
  };
}
export async function getZoekersBalie(): Promise<ZoekOverzicht> {
  const now = Date.now();
  const [list, sync, stats] = await Promise.all([
    prisma.realworksSearcher.findMany({
      where: { status: { in: actief } },
      select: {
        id: true,
        searcherId: true,
        status: true,
        type: true,
        clientName: true,
        priceMin: true,
        priceMax: true,
        locations: true,
        updatedAt: true,
        lastSyncedAt: true,
        mauticContactId: true,
      },
      orderBy: { clientName: "asc" },
    }),
    bron(),
    prisma.$queryRaw<
      { searcherId: string; sent: bigint; viewed: bigint; liked: bigint }[]
    >`SELECT searcherId, COUNT(dateSent) sent, COUNT(dateViewed) viewed, COUNT(CASE WHEN isLiked=1 THEN 1 END) liked FROM realworks_search_results GROUP BY searcherId`,
  ]);
  const index = new Map(stats.map((t) => [t.searcherId, t]));
  return {
    peildatum: new Date(now).toISOString(),
    laatsteRonde: sync.laatsteRonde,
    bezig: sync.bezig,
    regels: list.map((s) => {
      const t = index.get(s.searcherId);
      return {
        id: versie(s),
        naam: s.clientName || "Naam ontbreekt",
        soort:
          s.type === "BUYING"
            ? "Koop"
            : s.type === "RENTING"
              ? "Huur"
              : "Onbekend",
        status:
          s.status === "LOPEND" || s.status === "ACTIVE"
            ? "Lopend"
            : "Wachtend",
        minimum: s.priceMin,
        maximum: s.priceMax,
        plaatsen: locaties(s.locations),
        bijgewerkt: s.lastSyncedAt.toISOString(),
        controles: [
          ...controle(s, sync.known, now),
          ...(sync.issues.has(s.id) || sync.handmatig.has(s.searcherId)
            ? ["Relatie handmatig controleren"]
            : []),
        ],
        verzonden: Number(t?.sent || 0),
        bekeken: Number(t?.viewed || 0),
        favoriet: Number(t?.liked || 0),
      };
    }),
  };
}
export async function getZoekDetail(id: string): Promise<ZoekDetail | null> {
  const rowId = id.split(".")[0];
  const s = await prisma.realworksSearcher.findUnique({ where: { id: rowId } });
  if (!s || !actief.includes(s.status || "") || versie(s) !== id) return null;
  const [sync, matches, card] = await Promise.all([
    bron(),
    prisma.realworksSearchResult.findMany({
      where: { searcherId: s.searcherId },
      select: {
        exchangeObjectId: true,
        objectAddress: true,
        objectCity: true,
        objectPrice: true,
        dateSent: true,
        dateViewed: true,
        isLiked: true,
      },
    }),
    s.mauticContactId
      ? getContactFull(s.mauticContactId, AbortSignal.timeout(6000)).catch(
          () => null,
        )
      : null,
  ]);
  const issues = controle(s, sync.known, Date.now());
  if (sync.issues.has(s.id) || sync.handmatig.has(s.searcherId))
    issues.push("Relatie handmatig controleren");
  const identity = s.mauticContactId ? koppelControle(s.raw, card) : null;
  if (identity) issues.push(identity);
  let extra: string[] | null = null;
  if (card && !identity && card.id === s.mauticContactId) {
    if (!matchesSearcherFlag(card.contactTypeZoeker, true))
      issues.push("Zoekerstatus in Mautic wijkt af");
    try {
      extra = checkProfiel(
        card.zoekerData,
        s,
        matches.map((r) => r.exchangeObjectId),
      );
    } catch {
      extra = null;
    }
    if (extra === null)
      issues.push("Opdracht of resultaten wijken af in Mautic");
  } else if (card && !identity) issues.push("Controleer het contactnummer");
  if (sync.bezig) issues.push("Synchronisatie bezig, controleer na afloop");
  if (
    !sync.laatsteRonde ||
    Date.now() - Date.parse(sync.laatsteRonde) > 86400000
  )
    issues.push("Geen recente volledige ronde");
  const latest = await prisma.realworksSearcher.findUnique({
    where: { id: rowId },
    select: { id: true, updatedAt: true },
  });
  if (!latest || versie(latest) !== id) return null;
  const date = (v: Date | null) => v?.toISOString() || null;
  const time = (r: (typeof matches)[number]) =>
    Math.max(+(r.dateSent || 0), +(r.dateViewed || 0));
  return {
    id,
    controles: issues,
    ...regels(s.raw),
    toelichting: s.notes,
    broncontrole:
      extra !== null
        ? "Relatienummers, opdrachtstatus, type en resultaatnummers komen overeen."
        : "Koppeling met Mautic niet volledig bevestigd.",
    aanvullingen: issues.length ? [] : extra || [],
    actie: issues.length
      ? "Controleer eerst de opdracht en de relatie in Realworks. Houd opvolging aan."
      : s.status === "WACHT" || s.status === "WAITING"
        ? "Wacht op hervatting in Realworks."
        : "Controleer eerder aanbod en bespreek welke woonwensen nog gelden.",
    resultaten: matches
      .filter((r) => r.dateSent || r.dateViewed || r.isLiked)
      .sort((a, b) => time(b) - time(a))
      .map((r) => ({
        adres:
          [r.objectAddress, r.objectCity].filter(Boolean).join(", ") ||
          "Adres ontbreekt",
        prijs: r.objectPrice,
        verzonden: date(r.dateSent),
        bekeken: date(r.dateViewed),
        favoriet: r.isLiked === true,
      })),
  };
}
