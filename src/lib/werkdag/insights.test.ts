import { test } from "node:test";
import assert from "node:assert/strict";
import { changeDesk } from "./desk";
import { dayInsight, measured } from "./insights";
import { revenue } from "./revenue";
import { internal } from "./internal";
import { kinds, type DayCall } from "./core";
test("Twee keer terug na pauze zonder verouderde revisie te accepteren", () => {
  const pick = (project: string, revision: number, back = false) => ({
    mode: "pin" as const,
    work: "Taxatie",
    project,
    revision,
    back,
  });
  const a = changeDesk(undefined, 1, pick("A", 0));
  const b = changeDesk(a, 1, pick("B", 1));
  const c = changeDesk(b, 1, pick("C", 2));
  const p = changeDesk(c, 1, { mode: "pause", revision: 3 });
  assert.equal(changeDesk(p, 1, pick("B", 3, true)), undefined);
  assert.equal(changeDesk(p, 1, pick("A", 4, true)), undefined);
  const back = changeDesk(p, 1, pick("B", 4, true));
  assert.equal(changeDesk(back, 1, pick("A", 5, true))?.history?.length, 0);
  assert.ok(internal.every((p) => kinds.includes(p.work)));
});
test("Gesprek splitsen en tijd verplaatsen wijzigt geen CRM-koppeling", () => {
  const work = { start: 1, end: 201, work: "Taxatie", project: "A", id: "a" };
  const c = {
    start: 51,
    end: 81,
    project: "B",
    contact: true,
    id: "c",
  } as DayCall;
  const stats = () =>
    dayInsight(
      measured([{ kind: "block", ref: "block:a", payload: work }], [c], 301)
        .blocks,
    );
  const r = stats();
  assert.equal(c.context, "A");
  assert.equal(r.total, 200);
  assert.equal(r.longest, 120);
  assert.equal(r.interruptions, 1);
  c.timeProject = "A";
  assert.equal(stats().projects.get("A"), 200);
  assert.equal(stats().interruptions, 0);
  assert.equal(c.project, "B");
  assert.equal(
    dayInsight([work, { ...work, id: "p", work: "Pauze", start: 20, end: 40 }])
      .total,
    180,
  );
});
test("Ontbrekende, dubbele, foutieve en nul-facturen", () => {
  const i = {
    projectId: "A",
    debiteurenFactuurId: 1,
    status: "paid",
    paidAt: new Date(),
    amountExclCents: 0,
    syncError: null,
  };
  const map = new Map([["A", 10]]);
  assert.equal(revenue(map, [])[0].amount, null);
  assert.equal(revenue(map, [i])[0].amount, 0);
  assert.equal(revenue(map, [i, { ...i, projectId: "B" }])[0].amount, null);
  assert.equal(revenue(map, [{ ...i, syncError: "fout" }])[0].amount, null);
});
