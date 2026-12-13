import type { Prisma } from "@prisma/client";
import { eventsFor, watchSourceFresh, marketAddressKey, mutationAddressKey } from "./proposalWatch";
import { localDay } from "./office/time";
import { applySaleStage, mayAdvance, saleTarget } from "./saleStages";
import { listingKind } from "./energyLabelRules";

export type Listing = {
  id: number; code: string; status: string; street: string; number: string;
  postcode: string; city: string; condition: string; published: string;
  modified: string; ambiguous: number | boolean;
};
type Movement = Awaited<ReturnType<typeof eventsFor>>[number];
type Project = {
  realworksId: string | null; woningAdres: string | null; woningPostcode: string | null;
  woningPlaats: string | null; createdAt: Date; projectStatus: string | null;
};

const listingKey = (r: Listing) => marketAddressKey({
  woningAdres: r.street.trim()+" "+r.number.trim(), woningPlaats:r.city, woningPostcode:r.postcode,
});

// Published office record proves the object code. The market feed has separate
// exchange ids and a combined "Verkocht / Verhuurd" event, never use it alone.
export function compareSale(p: Project, listings: Listing[], events: Movement[], now: Date) {
  const matches = listings.filter(r => r.code.trim().toUpperCase() === p.realworksId);
  if (!matches.length) return "geen publicatie";
  if (matches.length !== 1 || matches[0].ambiguous) return "dubbele publicatie";
  const r = matches[0];
  const target = saleTarget(r.status);
  if (!target || !mayAdvance(p.projectStatus, target)) return "geen volgende fase";
  const key = marketAddressKey(p);
  if (!key || r.code !== p.realworksId || key !== listingKey(r) ||
      !/^(?:kosten koper|vrij op naam)$/i.test(r.condition.trim())) return "objectgegevens controleren";
  if (listings.some(other => other.id !== r.id && listingKey(other) === key &&
      Date.parse(other.published) >= Date.parse(r.published))) return "heraanmelding";
  const published = new Date(r.published), modified = new Date(r.modified);
  if (!(published <= modified && modified <= now && modified >= p.createdAt) ||
      (target !== "VERKOCHT" && +now - +modified > 45 * 86400000)) return "publicatiedatum";
  const ids = new Set(events.filter(e => mutationAddressKey(e) === key).map(e => e.exchangeObjectId));
  if (ids.size !== 1) return "geen uniek marktobject";
  const history = events.filter(e => ids.has(e.exchangeObjectId));
  for (const e of history) {
    if (mutationAddressKey(e) !== key || !/^[1-9]\d+$/.test(e.exchangeObjectId) ||
        e.brokerName?.trim().split(/[\r\n]/)[0].trim().toLowerCase() !== "de vree makelaardij b.v." ||
        !["new","removed","price_changed"].includes(e.mutationType) ||
        !e.sourceDate || !(e.sourceDate <= e.receivedAt && e.receivedAt <= now) ||
        (e.mutationType !== "price_changed" && (!e.mutationDate || localDay(e.sourceDate) < day(e))) ||
        listingKind(e.rawText) === "rent") return "tegenstrijdige mutatie";
  }
  const openings = history.filter(e => e.mutationType === "new");
  const exits = history.filter(e => e.mutationType === "removed");
  if (openings.length !== 1 || listingKind(openings[0].rawText) !== "sale") return "aanmelding controleren";
  const start = openings[0];
  // Allow different publication days in the local and exchange feeds, but not a prior mandate.
  if ((day(start) < localDay(p.createdAt) && Math.abs(+published - +start.mutationDate!) > 14 * 86400000) ||
      day(start) > localDay(modified)) return "publicatie en aanmelding verschillen";
  const exit = exits[0];
  if (target === "VERKOCHT") {
    if (exits.length !== 1 || !(exit.transactionPrice && exit.transactionPrice > 0) ||
        !/^Verkocht\s*\/\s*Verhuurd per \d{2}-\d{2}-\d{4}$/i.test(exit.mutationLabel.trim()) ||
        exit.mutationLabel.trim().slice(-10) !== day(exit).split("-").reverse().join("-") ||
        listingKind(exit.rawText) !== "sale" || day(exit) <= day(start) ||
        day(exit) < localDay(p.createdAt) || day(exit) > localDay(modified) ||
        history.some(e => e.mutationType === "price_changed" && localDay(e.sourceDate!) >= day(exit)))
      return "verkoop niet bevestigd";
  } else if (exit || day(start) < localDay(p.createdAt)) {
    return "afmelding of eerdere opdracht";
  }
  const evidence = exit ?? start;
  return { target, sourceAt: modified, source: ["wp",r.id,"rw",evidence.exchangeObjectId,day(evidence),r.modified].join(":") };
}
function day(e: Movement) { return e.mutationDate!.toISOString().slice(0,10); }

export async function reconcileSales(tx: Prisma.TransactionClient, listings: Listing[], now: Date, preview: boolean) {
  const last = await tx.realworksMutationIngestRun.findFirst({
    where: { sourceDate: { not: null }, parsed: { gt: 0 }, status: "success" },
    orderBy: { sourceDate: "desc" }, select: { sourceDate: true },
  });
  if (!watchSourceFresh(last?.sourceDate ?? null, now)) throw new Error("Mutatiebron niet actueel");
  const projects = await tx.project.findMany({
    where: { type: "VERKOOP", cancelledAt: null, projectStatus: {
      in: ["OTD_ONDERTEKEND","ACTIEF","LIVE_FUNDA","ONDER_BOD","KOOPAKTE","VERKOCHT_OV"],
    } },
    orderBy: { id: "asc" },
    select: { id: true, projectStatus: true, realworksId: true, woningAdres: true, woningPlaats: true,
      woningPostcode: true, createdAt: true, updatedAt: true },
  });
  const events = await eventsFor(tx, projects);
  const changes = [], held = [];
  for (const p of projects) {
    const evidence = compareSale(p,listings,events,now);
    if (typeof evidence === "string") {
      if (evidence !== "geen volgende fase") held.push({ code:p.realworksId, reason:evidence });
      continue;
    }
    const { target, sourceAt, source } = evidence;
    if (await applySaleStage(tx,p.id,p.updatedAt,target,source,sourceAt,now,preview))
      changes.push({ code:p.realworksId, from:p.projectStatus, to:target });
    else held.push({ code:p.realworksId, reason:"koppeling, fase of voorstel controleren" });
  }
  return { checked: projects.length, changes, held };
}
