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
export type Ack = Page & { ids: string[]; published?: boolean };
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
    !a?.published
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
      !!a.published &&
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
