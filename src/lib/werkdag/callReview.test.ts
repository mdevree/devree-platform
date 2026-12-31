import { test } from "node:test";
import assert from "node:assert/strict";
import { callReview } from "./callReview";
const call = {
  start: 9000,
  measuredEnd: 72000,
  now: 80000,
  dayEnd: 86400000,
  checked: true,
  contact: true,
  project: true,
};
test("Gekoppeld eigen gesprek telt direct met de gemeten eindtijd", () => {
  assert.deepEqual(callReview(call), { end: 72000, needsReview: false });
  assert.equal(
    callReview({ ...call, correction: { duration: 1000 } }).end,
    72000,
  );
  assert.deepEqual(
    callReview({ ...call, correction: { confirmed: true, duration: 67000 } }),
    { end: 76000, needsReview: false },
  );
});
test("Ontbrekende gegevens, een mislukte controle en Later blijven ter beoordeling", () => {
  for (const partial of [
    { contact: false },
    { project: false },
    { checked: false },
    { correction: { later: true } },
    { project: false, correction: { noProject: true } },
  ])
    assert.equal(callReview({ ...call, ...partial }).needsReview, true);
  assert.equal(
    callReview({
      ...call,
      project: false,
      correction: { confirmed: true, noProject: true },
    }).needsReview,
    false,
  );
});
test("Ongeldige duur wordt niet automatisch geboekt", () => {
  for (const bad of [
    { measuredEnd: 0 },
    { measuredEnd: 9000 },
    { measuredEnd: 90000 },
    { measuredEnd: NaN },
    { dayEnd: 60000 },
    { now: 80000000, measuredEnd: 50000000 },
  ]) {
    assert.deepEqual(callReview({ ...call, ...bad }), {
      end: 0,
      needsReview: true,
    });
  }
});
