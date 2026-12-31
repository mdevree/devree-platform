import { test } from "node:test";
import assert from "node:assert/strict";
import { workWindow, macIntervals, desktopChange, windowStamps } from "./mac";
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

test("Mac zonder gps opent en sluit alleen het eigen tijdvak", () => {
  const desk = { ...first, desktop: true };
  assert.deepEqual(
    desktopChange([], first.start, first.limit, "desktopStart", 0),
    first,
  );
  assert.deepEqual(workWindow([desk], 1100), desk);
  assert.equal(
    desktopChange([desk], 1300, desk.limit, "desktopStart", 1000),
    null,
  );
  assert.equal(
    desktopChange([desk], 1300, desk.limit, "desktopStop", 999),
    null,
  );
  assert.deepEqual(
    desktopChange([desk], 3400, desk.limit, "desktopStop", 1000),
    ended,
  );
  assert.equal(
    desktopChange([ended], 5500, first.limit, "desktopStart", 0),
    null,
  );
  assert.deepEqual(
    desktopChange([ended], 5000, first.limit, "desktopStart", 1000),
    resumed,
  );
  assert.equal(
    desktopChange([], first.limit, first.limit, "desktopStart", 0),
    null,
  );
  assert.deepEqual(macIntervals([event], [{ ...desk, end: 3400 }], 3900), [
    { ...event, end: 3400 },
  ]);
});
test("iPhone neemt over, de Mac herstart niet na pauze, geen locatie in de status", () => {
  const items = [
    { ref: "desktop:1000", kind: "desktop", payload: first },
    {
      ref: "route:a",
      kind: "track",
      payload: { ...resumed, points: [{ lat: 1 }] },
    },
    { ref: "a", kind: "mac", payload: event },
  ];
  const stamps = windowStamps(items);
  assert.equal(stamps.length, 2);
  assert.deepEqual(workWindow(stamps, 5100), resumed);
  assert.equal(
    desktopChange(stamps, 5300, first.limit, "desktopStop", 5000),
    null,
  );
  assert.equal(
    desktopChange(stamps, 5300, first.limit, "desktopStart", 5000),
    null,
  );
  assert.deepEqual(macIntervals([event], stamps, 5200), [
    { ...event, end: 5000 },
  ]);
  assert.equal(
    workWindow([stamps[0], { ...stamps[1], end: 5200 }], 5300),
    null,
  );
});
