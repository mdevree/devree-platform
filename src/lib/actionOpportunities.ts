import { currentListing, inMarketTransaction, mutationDay, untouchedOpportunity } from "./marketMutationOrder";
import { prisma } from "@/lib/prisma";
import { activePreferences, preferenceContext, type PreferenceEvent } from "./whatsappPreferences";

const CONTACT_COOLDOWN_DAYS = 7;

type RecalculateResult = {
  created: number;
  updated: number;
  skipped: number;
};

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function priorityFor(match: {
  matchingPercentage: number | null;
  dateViewed: Date | null;
  isLiked: boolean | null;
}) {
  if (match.isLiked) return "urgent";
  if (match.dateViewed) return "high";
  if ((match.matchingPercentage ?? 0) >= 95) return "high";
  return "normal";
}

function formatPrice(price: number | null) {
  if (!price) return null;
  return `€ ${price.toLocaleString("nl-NL")}`;
}

function reasonFor(params: {
  mutationType: string;
  matchingPercentage: number | null;
  dateViewed: Date | null;
  dateSent: Date | null;
  isLiked: boolean | null;
  objectAddress: string | null;
  objectCity: string | null;
  objectPrice: number | null;
}) {
  const parts: string[] = [];
  if (params.mutationType === "new") parts.push("Nieuw object in de mutatielijst");
  if (params.mutationType === "price_changed") parts.push("Prijswijziging op passend object");
  if (params.matchingPercentage !== null) parts.push(`${Math.round(params.matchingPercentage)}% Realworks-match`);
  if (params.dateViewed) parts.push("zoeker heeft dit object bekeken");
  else if (params.dateSent) parts.push("object is al naar de zoeker verzonden maar nog niet bekeken");
  if (params.isLiked) parts.push("zoeker heeft dit object geliket");

  const object = [params.objectAddress, params.objectCity].filter(Boolean).join(", ");
  const price = formatPrice(params.objectPrice);
  if (object || price) parts.push([object, price].filter(Boolean).join(" - "));
  return parts.join(". ");
}

export async function recalculateActionOpportunities(): Promise<RecalculateResult> {
  const result: RecalculateResult = { created: 0, updated: 0, skipped: 0 };
  const preferenceRows = await prisma.appSetting.findMany({where:{key:{startsWith:'wa_preferences:'}}});
  const preferenceByContact = new Map(preferenceRows.map(row=>[row.key, (row.value as unknown as {events?:PreferenceEvent[]}).events || []]));
  const recentMutations = await prisma.realworksObjectMutation.findMany({
    where: {
      mutationType: { in: ["new", "price_changed"] },
      receivedAt: { gte: daysAgo(45) },
    },
    orderBy: { receivedAt: "desc" },
    take: 1000,
  });

  // Closing an opportunity happens atomically with an accepted closure.
  // Never infer a closure from the presence of a historical mail.
  for (const mutation of recentMutations) {
    const day = mutationDay(mutation);
    const marketObject = day && day >= daysAgo(45).toISOString().slice(0, 10)
      ? await currentListing(prisma, mutation) : null;
    if (!marketObject) {
      result.skipped += 1;
      continue;
    }

    const matches = await prisma.realworksSearchResult.findMany({
      where: {
        exchangeObjectId: mutation.exchangeObjectId,
        OR: [
          { matchingPercentage: { gte: 90 } },
          { dateSent: { not: null } },
          { dateViewed: { not: null } },
          { isLiked: true },
        ],
      },
      take: 100,
    });

    for (const match of matches) {
      const searcher = await prisma.realworksSearcher.findUnique({
        where: { searcherId: match.searcherId },
      });
      if (!searcher || searcher.lastSyncedAt < daysAgo(1) || searcher.status !== "LOPEND" || searcher.type !== "BUYING") {
        result.skipped += 1;
        continue;
      }

      const recentPickedUp = await prisma.actionOpportunity.findFirst({
        where: {
          status: { in: ["open", "picked_up"] },
          realworksSearcherId: searcher.searcherId,
          createdAt: { gte: daysAgo(CONTACT_COOLDOWN_DAYS) },
        },
      });
      const sourceKey = `realworks:${searcher.searcherId}:${mutation.exchangeObjectId}:${mutation.mutationType}`;
      if (recentPickedUp && recentPickedUp.sourceKey !== sourceKey) {
        result.skipped += 1;
        continue;
      }

      const objectAddress = match.objectAddress || marketObject?.addressRaw || mutation.addressRaw;
      const objectCity = match.objectCity || marketObject?.city || mutation.city;
      const objectPrice = marketObject.askingPrice ?? mutation.askingPrice ?? match.objectPrice;
      const reason = reasonFor({
        mutationType: mutation.mutationType,
        matchingPercentage: match.matchingPercentage,
        dateViewed: match.dateViewed,
        dateSent: match.dateSent,
        isLiked: match.isLiked,
        objectAddress,
        objectCity,
        objectPrice,
      }) + preferenceContext(activePreferences(preferenceByContact.get('wa_preferences:'+searcher.mauticContactId) || []));
      const title = `${searcher.clientName || "Zoeker"} - ${objectAddress || "passend object"}`;

      const outcome = await inMarketTransaction(prisma, async (tx) => {
        // The listing may have closed while we loaded searcher details.
        if (!await currentListing(tx, mutation)) return "skipped" as const;
        const existing = await tx.actionOpportunity.findUnique({ where: { sourceKey }, select: { id: true } });
        const data = {
          priority: priorityFor(match),
          title,
          reason,
          suggestedAction: "Controleer de woonwensen, recent contact, actieve dossiers en afspraken voordat je contact voorstelt.",
          contactName: searcher.clientName,
          contactEmail: searcher.clientEmail,
          contactPhone: searcher.clientPhone,
          mauticContactId: searcher.mauticContactId,
          realworksSearcherId: searcher.searcherId,
          exchangeObjectId: mutation.exchangeObjectId,
          objectAddress,
          objectCity,
          objectPrice,
        };
        if (existing) {
          const result = await tx.actionOpportunity.updateMany({
            where: { id: existing.id, ...untouchedOpportunity }, data,
          });
          return result.count ? "updated" as const : "skipped" as const;
        }
        await tx.actionOpportunity.create({
          data: { ...data, sourceType: "realworks_object_match", sourceKey },
        });
        return "created" as const;
      });
      result[outcome] += 1;
    }
  }

  return result;
}

/** Refresh context only: Realworks remains responsible for candidate selection and match scores. */
export async function refreshWhatsAppPreferenceContext(contactIds:number[]) {
  let updated=0;
  for(const id of contactIds) {
    const row=await prisma.appSetting.findUnique({where:{key:'wa_preferences:'+id}});
    const events=(row?.value as unknown as {events?:PreferenceEvent[]})?.events || [];
    const suffix=preferenceContext(activePreferences(events));
    const opportunities=await prisma.actionOpportunity.findMany({where:{mauticContactId:id,status:{in:['open','picked_up']}},select:{id:true,reason:true}});
    for(const o of opportunities){
      const reason=(o.reason||'').split('. Woonwensen uit WhatsApp: ')[0]+suffix;
      if(reason!==o.reason){await prisma.actionOpportunity.update({where:{id:o.id},data:{reason}});updated++;}
    }
  }
  return updated;
}
