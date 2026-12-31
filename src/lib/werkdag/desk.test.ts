import { test } from "node:test";
import assert from "node:assert/strict";
import { currentDesk, changeDesk, acceptsSample } from "./desk";
import { macGroups } from "./context";
import { allocate } from "./core";
const start = 100000;
const period = { start, limit: start + 1000000 };
const input = {
  revision: 0,
  mode: "pin" as const,
  work: "Taxatie",
  project: "A",
};
test("Vaste keuze hoort bij één werkperiode en wisselen of pauze blokkeert oude metingen", () => {
  const d = changeDesk(undefined, start, input)!;
  assert.equal(currentDesk(d, null), undefined);
  assert.equal(currentDesk(d, { start: start + 1 }), undefined);
  assert.ok(acceptsSample(d, "Taxatie", "A", 1));
  assert.ok(!acceptsSample(d, "Taxatie", "A"));
  assert.ok(!acceptsSample(d, "Taxatie", "B", 1));
  assert.equal(changeDesk(d, start, input), undefined);
  const pause = changeDesk(d, start, { mode: "pause", revision: 1 })!;
  assert.equal(pause.project, "A");
  assert.ok(!acceptsSample(pause, "Taxatie", "A", 1));
  assert.ok(!acceptsSample(pause, "Taxatie", "A", 2));
  const switched = changeDesk(pause, start, {
    ...input,
    project: "B",
    revision: 2,
  })!;
  assert.ok(!acceptsSample(switched, "Stop", "", 1));
  assert.ok(acceptsSample(switched, "Taxatie", "B", 3));
  assert.equal(
    changeDesk(undefined, start, { ...input, work: "Pauze" }),
    undefined,
  );
  assert.equal(
    changeDesk(undefined, start, { ...input, project: "" }),
    undefined,
  );
});
const events = [0, 50, 100, 150, 200].map((delta) => ({
  at: start + delta * 1000,
  workStart: start,
  pinned: true,
  project: "A",
  work: "Taxatie",
}));
test("Werk blijft taxatie tijdens en na gesprek, netto zonder dubbeltelling", () => {
  const call = {
    id: "c",
    name: "",
    number: "",
    contact: true,
    project: "A",
    start: start + 15000,
    end: start + 45000,
  };
  const groups = macGroups(events, [period], period.limit, [call], []);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].work, "Taxatie");
  assert.deepEqual(
    allocate([...groups, { ...call, work: "Telefoon" }]).map((b) => b.net),
    [170000, 30000],
  );
});
test("Pauzes, ontbrekende signalen en eerdere wijzigingen maken een grens", () => {
  const run = (ev: typeof events) =>
    macGroups(ev, [period], period.limit, [], []);
  assert.equal(run([events[0], events[2]]).length, 0);
  const parts = run([
    events[0],
    { ...events[1], work: "Stop" },
    ...events.slice(2),
  ]);
  assert.equal(parts.length, 2);
  assert.equal(parts[1].start - parts[0].end, 50000);
  const b = run(events.slice(0, 3))[0];
  const edited = { ...b, measuredEnd: b.end, end: b.end - 20000 };
  for (const groups of [
    macGroups(events, [period], period.limit, [], [edited]),
    macGroups(events, [period], period.limit, [], [], [[b.id, b.end]]),
  ]) {
    assert.equal(groups.length, 2);
    assert.equal(groups[1].start, b.end);
  }
});
