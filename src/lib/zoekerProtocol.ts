import type { SweepLease, SweepState } from "./searcherSweepLease";
import {
  normalizeResult,
  normalizeSearcher,
} from "./realworksSearcherNormalization";

export const SWEEP_KEY = "realworks_searchers_sweep_43746";
export const STAGE = "rw-sealed-page:";
export type Page = {
  phase: "detail" | "results";
  page: number;
  total: number;
  searcherId: string;
};
export type Ack = Page & {
  ids: string[];
  published?: boolean;
  review?: boolean;
};
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const unique = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= 20000 &&
  v.every(
    (s) => typeof s === "string" && s.trim().length > 0 && s.length < 150,
  ) &&
  new Set(v).size === v.length;

export function verifyPage(
  state: SweepState | null | undefined,
  page: Page,
  searchers: unknown[],
  results: unknown[],
): Ack {
  if (
    !state ||
    !page ||
    !Number.isSafeInteger(page.page) ||
    page.page < 1 ||
    (page.phase === "detail" && page.page !== 1) ||
    page.searcherId !== state.ids[state.index] ||
    !page.searcherId ||
    page.phase !== state.phase ||
    page.page !== state.page ||
    !Number.isSafeInteger(page.total) ||
    page.total < 0 ||
    page.total > 20000
  )
    throw Error("Pagina wijkt af");
  const clean = {
    searcherId: page.searcherId,
    phase: page.phase,
    page: page.page,
    total: page.total,
  };
  if (page.phase === "detail") {
    if (
      results.length ||
      searchers.length !== 1 ||
      page.total !== 1 ||
      normalizeSearcher(searchers[0]).searcherId !== page.searcherId
    )
      throw Error("Onjuist detail");
    return { ...clean, ids: [] };
  }
  const offset = (page.page - 1) * 50;
  if (
    page.phase !== "results" ||
    searchers.length ||
    offset > page.total ||
    (offset > 0 && offset === page.total) ||
    results.length !== Math.min(50, page.total - offset) ||
    (offset > 0 && state.resultTotal !== page.total) ||
    (state.resultIds || []).length !== offset
  )
    throw Error("Onvolledige pagina");
  const ids = results.map((item) => {
    const r = normalizeResult(item);
    if (!r.exchangeObjectId || r.searcherId !== page.searcherId)
      throw Error("Verkeerd resultaat");
    return r.exchangeObjectId;
  });
  if (!unique([...(state.resultIds || []), ...ids]))
    throw Error("Dubbel resultaat");
  return { ...clean, ids };
}

export function accepts(current: SweepLease, next: SweepState) {
  const s = current.state;
  if (
    Object.keys(next).some(
      (k) =>
        ![
          "ids",
          "activeIds",
          "index",
          "phase",
          "page",
          "startedAt",
          "resultTotal",
          "resultIds",
        ].includes(k),
    ) ||
    !unique(next.ids) ||
    !unique(next.activeIds) ||
    !Number.isFinite(Date.parse(next.startedAt))
  )
    return false;
  const clean = next.resultTotal === undefined && next.resultIds === undefined;
  if (!s)
    return (
      next.phase === "detail" &&
      next.index === 0 &&
      next.page === 1 &&
      clean &&
      eq(next.ids, [
        ...new Set([...next.activeIds, ...(current.knownIds || [])]),
      ])
    );
  if (
    !eq(s.ids, next.ids) ||
    !eq(s.activeIds, next.activeIds) ||
    s.startedAt !== next.startedAt
  )
    return false;
  const a = current.receipt;
  if (
    s.phase === "results" &&
    next.index === s.index &&
    next.phase === "results" &&
    next.page === 1 &&
    clean &&
    !settled(a)
  )
    return true;
  if (
    !a ||
    s.phase !== a.phase ||
    s.page !== a.page ||
    a.searcherId !== s.ids[s.index]
  )
    return false;
  if (s.phase === "detail")
    return (
      next.index === s.index &&
      next.phase === "results" &&
      next.page === 1 &&
      clean
    );
  const all = [...(s.resultIds || []), ...a.ids];
  if (all.length === a.total)
    return (
      settled(a) &&
      next.index === s.index + 1 &&
      next.phase === "detail" &&
      next.page === 1 &&
      clean
    );
  return (
    next.index === s.index &&
    next.phase === "results" &&
    next.page === s.page + 1 &&
    next.resultTotal === a.total &&
    eq(all, next.resultIds)
  );
}

export const CHECK = "rw-link-review:";
export function v2Allowed(secret: string | null) {
  return (
    process.env.REALWORKS_SEARCHERS_V2 === "1" &&
    !!secret &&
    secret === process.env.N8N_WEBHOOK_SECRET
  );
}

// A review is an explicit, durable exception. It is not a successful Mautic write.
export function settled(ack?: Ack) {
  return (
    !!ack &&
    ack.phase === "results" &&
    (ack.published === true) !== (ack.review === true)
  );
}

// A partial capture has no reliable sequence number. Once managed, a searcher
// is refreshed from Realworks by the durable round, never by a stale replay.
export function managedIds(lease: SweepLease) {
  return new Set([
    ...(lease.managedIds ?? []),
    ...(lease.protocol === 2 ? (lease.state?.ids ?? []) : []),
  ]);
}
export function partitionCaptures(
  lease: SweepLease,
  batch: { searchers: unknown[]; results: unknown[] },
) {
  const managed = managedIds(lease);
  const searchers = batch.searchers.filter(
    (x) => !managed.has(normalizeSearcher(x).searcherId ?? ""),
  );
  const results = batch.results.filter(
    (x) => !managed.has(normalizeResult(x).searcherId ?? ""),
  );
  return {
    searchers,
    results,
    scheduled:
      batch.searchers.length +
      batch.results.length -
      searchers.length -
      results.length,
  };
}
export function preferNewReader(lease: SweepLease, now: number) {
  return (
    !!lease.managedIds?.length &&
    !lease.state &&
    now < (lease.nextRunAt ?? 0) + 30 * 60000
  );
}

export function reviewMissing(lease: SweepLease, id: unknown) {
  const s = lease.state;
  if (
    lease.protocol !== 2 ||
    !s ||
    s.phase !== "detail" ||
    s.page !== 1 ||
    !id ||
    id !== s.ids[s.index] ||
    (lease.receipt &&
      (lease.receipt.phase !== "detail" ||
        lease.receipt.searcherId !== id ||
        lease.receipt.page !== 1 ||
        lease.receipt.published ||
        lease.receipt.review))
  )
    return null;
  return {
    ...lease,
    receipt: undefined,
    state: { ...s, index: s.index + 1 },
    reviewIds: [...new Set([...(lease.reviewIds ?? []), s.ids[s.index]])],
  };
}
