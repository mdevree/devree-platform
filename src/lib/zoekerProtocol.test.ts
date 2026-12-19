import test from "node:test";
import assert from "node:assert/strict";
import { accepts, verifyPage, v2Allowed } from "./zoekerProtocol";
import { claimSweep, ownsSweep, SWEEP_LEASE } from "./searcherSweepLease";
import { seal, unseal } from "./zoekerStage";
import {
  controle,
  koppelControle,
  checkProfiel,
  regels,
} from "./zoekerControle";
import { conceptStap } from "./zoekerWerk";
import { visiblePurposes } from "./office/draft";
const init = {
  ids: ["a", "b"],
  activeIds: ["a"],
  index: 0,
  phase: "detail",
  page: 1,
  startedAt: "2026-12-19T13:00:00Z",
};
const state = { ...init, phase: "results" };
const page = { phase: "results" as const, page: 1, searcherId: "a", total: 51 };
const results = Array.from({ length: 50 }, (_, i) => ({
  searcherId: "a",
  exchangeObjectId: String(i),
}));
test("start preserves all known assignments and rejects stray fields or skipped work", () => {
  assert.ok(accepts({ knownIds: ["b"] }, init));
  assert.ok(!accepts({}, init));
  assert.ok(
    !accepts({ knownIds: ["b"] }, { ...init, extra: 1 } as typeof init),
  );
  assert.ok(!accepts({ state: init }, state));
  const receipt = verifyPage(
    init,
    { ...page, phase: "detail", total: 1 },
    [{ id: "a" }],
    [],
  );
  assert.ok(accepts({ state: init, receipt }, state));
  assert.throws(() =>
    verifyPage(init, { ...page, phase: "detail", total: 1 }, [{ id: "b" }], []),
  );
});
test("reject partial, duplicate, foreign or misnumbered rows", () => {
  for (const r of [
    results.slice(1),
    [...results.slice(1), results[1]],
    [...results.slice(1), { ...results[0], searcherId: "b" }],
  ])
    assert.throws(() => verifyPage(state, page, [], r));
  assert.throws(() => verifyPage(state, { ...page, page: 2 }, [], results));
});
test("only committed last page advances, renewal keeps receipt and a new lease fences the old writer", () => {
  const ack = verifyPage(state, page, [], results);
  const second = { ...state, page: 2, resultTotal: 51, resultIds: ack.ids };
  assert.ok(accepts({ state, receipt: ack }, second));
  assert.ok(!accepts({ state, receipt: ack }, { ...second, resultIds: [] }));
  const receipt = verifyPage(
    second,
    { ...page, page: 2 },
    [],
    [{ ...results[0], exchangeObjectId: "50" }],
  );
  const next = { ...init, index: 1 };
  assert.ok(!accepts({ state: second, receipt }, next));
  const first = claimSweep(
    { state: second, receipt: { ...receipt, published: true }, runId: "x" },
    "A",
    1,
    "t",
  )!;
  const takeover = claimSweep(first, "B", 2 + SWEEP_LEASE, "u")!;
  assert.ok(!ownsSweep(takeover, "A", "t", 2 + SWEEP_LEASE));
  assert.ok(accepts(takeover, next));
  assert.ok(!accepts(takeover, state));
  assert.equal(takeover.runId, "x");
});
test("zero results still require receipt, payload cannot inject a published flag", () => {
  const receipt = verifyPage(
    state,
    { ...page, total: 0, published: true } as typeof page,
    [],
    [],
  );
  assert.equal(receipt.published, undefined);
  assert.ok(!accepts({ state, receipt }, { ...init, index: 1 }));
  assert.ok(!v2Allowed(null));
});
test("encrypted page belongs to a unique round, page and index", (t) => {
  const old = process.env.NEXTAUTH_SECRET;
  t.after(() => {
    if (old === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = old;
  });
  process.env.NEXTAUTH_SECRET = "synthetic-only";
  const slot = { runId: "x", index: 0, page: 1, phase: "results" };
  const sealed = seal(slot, results);
  assert.deepEqual(unseal(slot, sealed), results);
  assert.notEqual(sealed, seal(slot, results));
  for (const variant of [
    { runId: "y" },
    { page: 2 },
    { index: 1 },
    { phase: "detail" },
  ])
    assert.throws(() => unseal({ ...slot, ...variant }, sealed));
});
test("multiple or conflicting owners and missing numbers fail closed", () => {
  const c = { code: "a", id: 2 },
    card = { realworksCode: "a", realworksSystemId: "2" };
  assert.equal(koppelControle({ clients: [c] }, card), null);
  for (const clients of [[], [c, c], [{ code: "b", id: 2 }], [{ code: "a" }]])
    assert.ok(koppelControle({ clients }, card));
  assert.ok(koppelControle({ clients: [c] }, null));
  assert.equal(
    controle(
      { mauticContactId: null, searcherId: "x", lastSyncedAt: new Date(0) },
      ["a"],
      86400001,
    ).length,
    3,
  );
});
test("only matching assignment, type and complete unique results reveal additional wishes", () => {
  const s = { searcherId: "a", type: "BUYING", status: "LOPEND" };
  const x = { ...s, results: results.slice(0, 2) };
  const data = (searchers: unknown[]) =>
    JSON.stringify({
      realworks: { searchers },
      activePersonalPreferences: [{ label: "tuin" }],
    });
  assert.deepEqual(checkProfiel(data([x]), s, ["0", "1"]), ["tuin"]);
  for (const jobs of [
    [],
    [x, x],
    [{ ...x, status: "WACHT" }],
    [{ ...x, type: "RENTING" }],
    [{ ...x, results: [results[0], results[0]] }],
  ])
    assert.equal(checkProfiel(data(jobs), s, ["0", "1"]), null);
  assert.deepEqual(
    regels({
      objectKind: "WOONHUIS",
      price: { max: 1 },
      hardSoftCriteria: [
        { criteriaName: "OBJECT_KIND", criteriaType: "SOFT" },
        { criteriaName: "PRICE", criteriaType: "HARD" },
      ],
    }),
    { eisen: ["Budget op kaart"], wensen: ["Woonhuis"] },
  );
});
test("unconfirmed delivery warns against sending again and reviewer-only purposes remain private", () => {
  for (const status of ["sending", "uncertain", "failed"])
    assert.match(conceptStap("draft", status), /Niet opnieuw/);
  assert.deepEqual(visiblePurposes("test@example.invalid"), {
    purpose: { notIn: ["zoekmelding", "bezichtiging_followup_persoonlijk"] },
  });
});

test("every held assignment advances as review only and cannot reset a settled result", async () => {
  const { settled, partitionCaptures, reviewMissing, preferNewReader } =
    await import("./zoekerProtocol");
  const overlapsPage = (
    l: import("./searcherSweepLease").SweepLease,
    b: { searchers: unknown[]; results: unknown[] },
  ) => partitionCaptures(l, b).scheduled > 0;
  const managed = { managedIds: ["a"], nextRunAt: 1000 };
  assert.ok(overlapsPage(managed, { searchers: [], results }));
  assert.ok(preferNewReader(managed, 1000));
  assert.ok(!preferNewReader(managed, 31 * 60000));
  const held = reviewMissing({ protocol: 2, state: init }, "a");
  assert.equal(held?.state.index, 1);
  assert.deepEqual(held?.reviewIds, ["a"]);
  assert.equal(reviewMissing({ protocol: 2, state: init }, "b"), null);
  assert.equal(reviewMissing({ protocol: 2, state }, "a"), null);
  const receipt = { ...page, total: 0, ids: [], review: true };
  assert.ok(settled(receipt));
  assert.ok(!settled({ ...receipt, published: true }));
  assert.ok(accepts({ state, receipt }, { ...init, index: 1 }));
  assert.ok(!accepts({ state, receipt }, state));
  assert.ok(overlapsPage({ protocol: 2, state }, { searchers: [], results }));
  assert.ok(
    overlapsPage(
      { protocol: 2, state },
      { searchers: [{ id: "a" }], results: [] },
    ),
  );
  assert.ok(
    !overlapsPage(
      { protocol: 2, state },
      { searchers: [{ id: "outside" }], results: [] },
    ),
  );
  assert.ok(!overlapsPage({ protocol: 1, state }, { searchers: [], results }));
  assert.ok(
    !overlapsPage({ protocol: 2, state: null }, { searchers: [], results }),
  );
});
