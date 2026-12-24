import { koppelControle } from "./zoekerControle";
import { CHECK } from "./zoekerProtocol";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mirrorSearchProfile } from "./searcherComparison";
import { withProfileLock } from "./contactProfileLock";
import { prisma } from "./prisma";
import {
  findUniqueRealworksContact,
  getContactFull,
  updateContact,
} from "./mautic";
import {
  normalizeSearcher,
  normalizeResult,
  jsonValue,
} from "./realworksSearcherNormalization";

export function mergeSearcher(
  previous: unknown,
  incoming: unknown,
): Record<string, unknown> {
  const old = (previous || {}) as Record<string, unknown>;
  const wrapper = (incoming || {}) as Record<string, unknown>;
  const next = (wrapper.node || wrapper) as Record<string, unknown>;
  const merged = { ...old, ...next };
  if (Array.isArray(next.clients) && Array.isArray(old.clients)) {
    const previousClients = old.clients;
    merged.clients = next.clients.map((client) => ({
      ...previousClients.find(
        (c: Record<string, unknown>) => c.id === client.id,
      ),
      ...client,
    }));
  }
  return merged;
}

async function syncProfile(contactId: number) {
  const contact = await getContactFull(contactId, AbortSignal.timeout(20000));
  if (!contact) throw new Error("Mautic profile unavailable");
  const searchers = await prisma.realworksSearcher.findMany({
    where: { mauticContactId: contactId },
    orderBy: { searcherId: "asc" },
  });
  if (
    searchers.length &&
    (await prisma.appSetting.findFirst({
      where: { key: { in: searchers.map((s) => CHECK + s.id) } },
      select: { id: true },
    }))
  )
    return "identity";
  const issues = searchers.filter((s) => koppelControle(s.raw, contact));
  if (issues.length) {
    for (const s of issues) {
      const key = CHECK + s.id;
      await prisma.appSetting.upsert({
        where: { key },
        create: { key, value: "numbers" },
        update: { value: "numbers" },
      });
    }
    return "identity";
  }
  const profiles = [];
  for (const s of searchers) {
    const results = await prisma.realworksSearchResult.findMany({
      where: { searcherId: s.searcherId },
      orderBy: { exchangeObjectId: "asc" },
      select: {
        exchangeObjectId: true,
        objectAddress: true,
        objectCity: true,
        objectPrice: true,
        searchResultStatus: true,
        matchingPercentage: true,
        dateFound: true,
        dateSent: true,
        dateViewed: true,
        dateContactFormClicked: true,
        isLiked: true,
      },
    });
    profiles.push({
      searcherId: s.searcherId,
      status: s.status,
      type: s.type,
      budget: { min: s.priceMin, max: s.priceMax },
      locations: s.locations,
      criteria: s.criteria,
      notes: s.notes,
      sourceDetails: s.raw,
      results,
    });
  }
  const summary = profiles
    .map((s) => {
      const raw = s.sourceDetails as Record<string, unknown> | null;
      const properties = raw?.properties as Record<string, unknown> | undefined;
      const locations = s.locations as {
        edges?: Array<{ displayName?: string }>;
      } | null;
      return [
        `Zoekopdracht ${s.searcherId}: ${s.status}`,
        locations?.edges
          ?.map((l) => l.displayName)
          .filter(Boolean)
          .join(", "),
        `Budget: ${s.budget.min ?? "niet ingevuld"} - ${s.budget.max ?? "niet ingevuld"}`,
        properties?.numOfBedroomsFrom
          ? `Vanaf ${properties.numOfBedroomsFrom} slaapkamers`
          : null,
        `${s.results.filter((r) => r.dateSent).length} verzonden woningen; ${s.results.filter((r) => r.dateViewed).length} bekeken; ${s.results.filter((r) => r.isLiked === true).length} geliket`,
        s.notes,
      ]
        .filter(Boolean)
        .join("; ");
    })
    .join("\n");
  const realworks = { source: "Realworks", summary, searchers: profiles };
  const active = searchers.some((s) =>
    ["LOPEND", "WACHT", "ACTIVE", "WAITING"].includes(s.status || ""),
  );
  return mirrorSearchProfile(contactId, contact, realworks, active, {
    read: getContactFull,
    write: (id, fields, signal) => updateContact(id,fields,signal,{search:contact.zoekerData}),
  });
}

type Guard = (tx: Prisma.TransactionClient) => Promise<void>;
export async function ingestSearchers(
  payload: { searchers?: unknown[]; results?: unknown[] },
  guard?: Guard,
) {
  const contactIds = new Set<number>();
  const resultSearcherIds = new Set<string>();
  let searchers = 0,
    results = 0,
    profileWarnings = 0,
    profiles = 0;
  async function saveResults(db: Prisma.TransactionClient) {
    if (!payload.results?.length) return;
    // 1.21.3 sends result pages separately. A conflicting owner freezes the original.
    const ownerFlags = await db.appSetting.findMany({
      where: { key: { startsWith: CHECK }, value: { equals: "owner" } },
      select: { key: true },
    });
    const held = new Set(
      ownerFlags.length
        ? (
            await db.realworksSearcher.findMany({
              where: {
                id: { in: ownerFlags.map((f) => f.key.slice(CHECK.length)) },
              },
              select: { searcherId: true },
            })
          ).map((s) => s.searcherId)
        : [],
    );
    for (const item of payload.results || []) {
      const r = normalizeResult(item);
      if (!r.searcherId || !r.exchangeObjectId)
        throw new Error("Missing search result identity");
      if (held.has(r.searcherId)) {
        profileWarnings++;
        continue;
      }
      const data = {
        ...r,
        searcherId: r.searcherId,
        exchangeObjectId: r.exchangeObjectId,
        matchedCriteria: jsonValue(r.matchedCriteria),
        nonMatchedCriteria: jsonValue(r.nonMatchedCriteria),
        raw: jsonValue(r.raw),
        lastSyncedAt: new Date(),
      };
      await db.realworksSearchResult.upsert({
        where: {
          searcherId_exchangeObjectId: {
            searcherId: r.searcherId,
            exchangeObjectId: r.exchangeObjectId,
          },
        },
        create: data,
        update: data,
      });
      resultSearcherIds.add(r.searcherId);
      results++;
    }
  }
  for (const item of payload.searchers || []) {
    const first = normalizeSearcher(item);
    const searcherId = first.searcherId;
    if (!searcherId) throw new Error("Missing searcher ID");
    const existing = await prisma.realworksSearcher.findUnique({
      where: { searcherId },
    });
    if (
      existing &&
      (
        await prisma.appSetting.findUnique({
          where: { key: CHECK + existing.id },
          select: { value: true },
        })
      )?.value === "owner"
    ) {
      profileWarnings++;
      continue;
    }
    const s = normalizeSearcher(mergeSearcher(existing?.raw, item));
    const relationCode =
      Array.isArray(s.raw.clients) && s.raw.clients[0]?.code != null
        ? String(s.raw.clients[0].code)
        : null;
    let contactId = await findUniqueRealworksContact(
      s.relationSystemId,
      s.clientEmail,
      relationCode,
      s.clientName,
      s.clientPhone,
    );
    // A changed owner needs review. Keep the existing record and never transfer a draft.
    if (
      existing?.mauticContactId &&
      (existing.mauticContactId !== contactId ||
        (existing.relationSystemId &&
          s.relationSystemId &&
          existing.relationSystemId !== s.relationSystemId))
    ) {
      const key = CHECK + existing.id;
      await prisma.appSetting.upsert({
        where: { key },
        create: { key, value: "owner" },
        update: { value: "owner" },
      });
      profileWarnings++;
      continue;
    }
    if (!existing?.mauticContactId && contactId) {
      const card = await getContactFull(contactId, AbortSignal.timeout(20000));
      if (!card || card.id !== contactId || koppelControle(s.raw, card))
        contactId = null;
    }
    const data = {
      ...s,
      searcherId,
      mauticContactId: contactId,
      locations: jsonValue(s.locations),
      criteria: jsonValue(s.raw),
      raw: jsonValue(s.raw),
      lastSyncedAt: new Date(),
    };
    await prisma.$transaction(
      async (tx) => {
        if (guard) await guard(tx);
        const current = await tx.realworksSearcher.findUnique({
          where: { searcherId },
          select: { mauticContactId: true, updatedAt: true },
        });
        if (current?.updatedAt.getTime() !== existing?.updatedAt.getTime())
          throw Error("Searcher changed; retry");
        await tx.realworksSearcher.upsert({
          where: { searcherId },
          create: data,
          update: data,
        });
        if (
          existing &&
          (
            await tx.appSetting.findUnique({
              where: { key: CHECK + existing.id },
              select: { value: true },
            })
          )?.value === "owner"
        )
          throw Error("Owner review required");
        if (guard) {
          await saveResults(tx);
          if (contactId) {
            const key = "searcher_profile_reconcile:" + contactId;
            const value = randomUUID();
            await tx.appSetting.upsert({
              where: { key },
              create: { key, value },
              update: { value },
            });
          }
        }
      },
      { isolationLevel: "Serializable", timeout: guard ? 30000 : 5000 },
    );
    if (contactId) contactIds.add(contactId);
    searchers++;
  }
  if (!guard) await saveResults(prisma);
  if (resultSearcherIds.size) {
    const linked = await prisma.realworksSearcher.findMany({
      where: { searcherId: { in: [...resultSearcherIds] } },
      select: { mauticContactId: true },
    });
    linked.forEach((s) => {
      if (s.mauticContactId) contactIds.add(s.mauticContactId);
    });
  }
  // Persist former owners until Mautic confirms that their copy has been rebuilt.
  const pendingOwners = await prisma.appSetting.findMany({
    where: {
      key: guard
        ? {
            in: [...contactIds].map((id) => "searcher_profile_reconcile:" + id),
          }
        : { startsWith: "searcher_profile_reconcile:" },
    },
    orderBy: { updatedAt: "asc" },
    take: 40,
  });
  const markers = new Map(
    pendingOwners.map((row) => [Number(row.key.split(":")[1]), row]),
  );
  for (const id of markers.keys()) contactIds.add(id);

  for (const contactId of contactIds) {
    const outcome = await withProfileLock(String(contactId), () =>
      syncProfile(contactId),
    );
    if (outcome === "flag_mismatch" || outcome === "identity") {
      profileWarnings++;
      // A held owner already has a persistent review marker. Do not retry
      // this card during unrelated batches. Only remove the exact pending token.
      if (outcome === "flag_mismatch") {
        const linked = await prisma.realworksSearcher.findMany({
          where: { mauticContactId: contactId },
          select: { id: true },
        });
        for (const row of linked) {
          const key = CHECK + row.id;
          await prisma.appSetting.upsert({
            where: { key },
            create: { key, value: "flag" },
            update: {},
          });
        }
      }
    } else profiles++;
    const marker = markers.get(contactId);
    if (marker && typeof marker.value === "string") {
      await prisma.appSetting.deleteMany({
        where: { key: marker.key, value: { equals: marker.value } },
      });
    }
  }
  return { searchers, results, profiles, profileWarnings };
}

// Serialize browser batches; unlike discovery captures this path does not archive
// entire network responses or recalculate every opportunity after every request.
let pending: Promise<unknown> = Promise.resolve();
export function queueSearcherIngest(
  payload: Parameters<typeof ingestSearchers>[0],
) {
  return serialIngest(() => ingestSearchers(payload));
}
export function serialIngest<T>(job: () => Promise<T>) {
  const result = pending.then(job);
  pending = result.catch(() => undefined);
  return result;
}
