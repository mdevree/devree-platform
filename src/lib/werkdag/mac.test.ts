import { test } from "node:test";
import assert from "node:assert/strict";
import { workWindow, macIntervals } from "./mac";
const first = { start: 1000, limit: 1000000 };
const ended = { ...first, end: 3400 };
const resumed = { ...first, start: 5000 };
const event = {
  workStart: first.start,
  work: "Taxatie",
  project: "",
  at: 1200,
};
test("Werkdag volgt de nieuwste iPhone-periode en vervalt bij pauze en daggrens", () => {
  assert.equal(workWindow([], 1200), null);
  assert.equal(workWindow([first], 999), null);
  assert.deepEqual(workWindow([first], 1000), first);
  assert.equal(workWindow([first], first.limit), null);
  assert.equal(workWindow([ended], 3400), null);
  assert.deepEqual(workWindow([resumed, ended], 5100), resumed);
  assert.equal(workWindow([first, { ...resumed, end: 5100 }], 5200), null);
  assert.equal(workWindow([first, first], 2000), null);
});
test("Verlate stop en korte pauze blijven buiten de voorgestelde Mac-tijd", () => {
  const second = { ...event, at: 5100, workStart: 5000 };
  assert.deepEqual(
    macIntervals(
      [
        second,
        event,
        { ...event, at: 3600 },
        { ...second, work: "Stop", at: 5400 },
      ],
      [ended, resumed],
      5500,
    ),
    [
      { ...event, end: 3400 },
      { ...second, end: 5400 },
    ],
  );
  assert.deepEqual(macIntervals([event], [first], 2000), []);
  assert.deepEqual(macIntervals([event], [first], first.limit), []);
  assert.deepEqual(macIntervals([event], [ended], 3600), [
    { ...event, end: 3400 },
  ]);
  assert.deepEqual(macIntervals([event], [resumed], 6000), []);
  assert.deepEqual(macIntervals([event], [first, resumed], 6000), [
    { ...event, end: 5000 },
  ]);
});
test("Bestaande voorstellen zonder segment blijven werken", () => {
  const old = { work: "Overig", project: "", at: 100 };
  assert.deepEqual(
    macIntervals([old, { ...old, at: 300, work: "Stop" }], [], 500),
    [{ ...old, end: 300 }],
  );
});
