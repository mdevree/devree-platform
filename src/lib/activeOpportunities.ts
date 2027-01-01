import {purchaseChecks} from "./office/buyer";
import type {SweepLease} from "./searcherSweepLease";
import { CHECK,SWEEP_KEY } from "./zoekerProtocol";
import { isCurrentListing, mutationDay, sourceSelection } from "./marketMutationOrder";
import {generalPause} from "./office/hold";
import { prisma } from "./prisma";

// Bewaar de ruwe historie. Alleen een aantoonbaar nieuwe aanleiding hoort in de werklijst.
export async function activeOpportunityIds(now = new Date()) {
  const fresh = new Date(+now - 86400000);
  const recent = new Date(+now - 14 * 86400000);
  const open = await prisma.actionOpportunity.findMany({
    where: { status: "open" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      sourceType: true,
      sourceKey: true,
      realworksSearcherId: true,
      exchangeObjectId: true,
      mauticContactId: true,
      createdAt: true,
    },
  });
  const people = open.flatMap((o) =>
    o.mauticContactId ? [o.mauticContactId] : [],
  );
  const ids = open.flatMap((o) =>
    o.exchangeObjectId ? [o.exchangeObjectId] : [],
  );
  const [searchers, results, active, mutations, agenda, wa, calls, drafts] =
    await Promise.all([
      prisma.realworksSearcher.findMany({
        where: {
          status: "LOPEND",
          type: "BUYING",
          lastSyncedAt: { gte: fresh },
        },
        select: {id:true, searcherId: true, mauticContactId: true },
      }),
      prisma.realworksSearchResult.findMany({
        where: { exchangeObjectId: { in: ids } },
        select: {
          searcherId: true,
          exchangeObjectId: true,
          dateSent: true,
          dateViewed: true,
          lastSyncedAt: true,
        },
      }),
      prisma.marketObjectSource.findMany({
        where: {
          source: "realworks",
          sourceObjectId: { in: ids },
          marketObject: { status: "active" },
        },
        select: {
          sourceObjectId: true,
          marketObject: { select: {
            status: true, closedAt: true, lastSeenAt: true, lastMutationAt: true,
            sources: sourceSelection,
          } },
        },
      }),
      prisma.realworksObjectMutation.findMany({
        where: { exchangeObjectId: { in: ids }, receivedAt: { gte: recent } },
        select: {
          exchangeObjectId: true,
          mutationType: true,
          mutationDate: true,
          sourceDate: true,
          sourceMessageId: true,
          receivedAt: true,
        },
        orderBy: { receivedAt: "desc" },
      }),
      prisma.agendaAfspraak.findMany({
        where: {
          mauticContactId: { in: people },
          aginactive: false,
          agstatus: "Definitief",
          agbegin: { gte: fresh },
        },
        select: { mauticContactId: true },
      }),
      prisma.waConversation.findMany({
        where: {
          mauticContactId: { in: people },
          lastMessageAt: { gte: fresh },
        },
        select: { mauticContactId: true },
      }),
      prisma.call.findMany({
        where: { mauticContactId: { in: people }, timestamp: { gte: fresh } },
        select: { mauticContactId: true },
      }),
      prisma.followUpDraft.findMany({
        where: {
          mauticContactId: { in: people },
          OR: [
            { sentAt: { gte: fresh } },
            { status: { in: ["draft", "approved"] } },
          ],
        },
        select: { mauticContactId: true },
      }),
    ]);
  const lease=(await prisma.appSetting.findUnique({where:{key:SWEEP_KEY},select:{value:true}}))?.value as SweepLease|undefined;
  const needsReview=new Set([...(lease?.lastReviewIds??[]),...(lease?.reviewIds??[])]);
  const review = new Set((await prisma.appSetting.findMany({where:{key:{startsWith:CHECK}},select:{key:true}})).map(s=>s.key.slice(CHECK.length)));
  const skip = new Set(
    [...agenda, ...wa, ...calls, ...drafts].map((x) => x.mauticContactId),
  );
  const holds=await prisma.officeReview.findMany({where:{contactId:{in:people},state:"rust",kind:"pause"},select:{contactId:true,title:true}});
  for(const h of holds)if(h.contactId&&generalPause(h.title))skip.add(h.contactId);
  const queued = await prisma.officeReview.findMany({
    where: {kind:"zoekadvies",contactId:{in:people},OR:[{state:{in:["signaal","herzien","akkoord","verzenden","onzeker","reactietermijn","kanaalcheck","na_poging","eindcontrole","dossiercheck"]}},{state:{in:["afgehandeld","overgeslagen","verzonden"]},updatedAt:{gte:recent}}]},
    select:{sourceKey:true,contactId:true}
  });
  const buyers = await purchaseChecks(searchers.flatMap(s=>s.mauticContactId && people.includes(s.mauticContactId)?[s.mauticContactId]:[]),now);
  return open
    .filter((o) => {
      if (o.sourceType !== "realworks_object_match") return true;
      const c = o.mauticContactId;
      if (
        !c ||
        skip.has(c) || buyers.has(c) ||
        queued.some(q=>q.contactId===c && /^zoek(check|vervolg)\//.test(q.sourceKey)) ||
        o.createdAt < recent ||
        !searchers.some(
          (s) =>
            s.searcherId === o.realworksSearcherId && s.mauticContactId === c && !review.has(s.id) && !needsReview.has(s.searcherId),
        )
      )
        return false;
      const r = results.find(
        (s) =>
          s.searcherId === o.realworksSearcherId &&
          s.exchangeObjectId === o.exchangeObjectId,
      );
      const object = active.find((x) => x.sourceObjectId === o.exchangeObjectId)?.marketObject;
      const m = mutations.find((x) => x.exchangeObjectId === o.exchangeObjectId &&
        isCurrentListing(object ?? null, x));
      if (
        !r ||
        r.lastSyncedAt < fresh ||
        !m ||
        (mutationDay(m) ?? "") < recent.toISOString().slice(0, 10) ||
        !o.sourceKey.endsWith(":" + m.mutationType)
      )
        return false;
      if (!["new", "price_changed"].includes(m.mutationType)) return false;
      if (m.mutationType === "price_changed" && queued.some(q=>q.sourceKey.startsWith("zoekadvies/"+c+"/prijs/"+o.exchangeObjectId+"/"))) return false;
      if (
        [r.dateSent, r.dateViewed].some(
          (d) => d && (m.mutationType !== "price_changed" || d >= m.receivedAt),
        )
      )
        return false;
      skip.add(c);
      return true;
    })
    .map((o) => o.id);
}
