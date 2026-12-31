import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocate,
  focusAppliesAtStop,
  focusChange,
  focusAfterStop,
  dayOf,
  journeys,
  question,
  moving,
  minute,
  notifyTime,
  ownerAllowed,
  quietUntil,
  validBlock,
  validDay,
  validTrack,
  viewHint,
  visitUntil,
  type Point,
} from "./core";
import { amsterdamTime } from "../pbx/core";
const day = "2026-12-30",
  start = +amsterdamTime(day, 14 * 60),
  m = minute;
const point = (d: number, lat = 51.88): Point => ({
  lat,
  lon: 4.3,
  t: start + d * m,
  accuracy: 7,
});
const track = {
  id: "e993c3a9-f774-4b46-9e76-6ba775d10128",
  start,
  limit: +amsterdamTime(day, 1260),
  points: [point(0), point(1, 51.89)],
};
const visit = {
  id: "visit",
  start,
  end: start + 30 * m,
  name: "Taxatie",
  external: true,
  project: "A",
  address: "Test 1",
  pin: point(0),
};
const block = (work: string, id: string, t: number, length: number) => ({
  id,
  work,
  project: id,
  start: start + t * m,
  end: start + (t + length) * m,
});
test("acht minuten verkoop binnen dertig minuten rit", () => {
  const a = allocate([
    block("Reistijd", "A", 0, 30),
    block("Telefoon", "B", 5, 8),
  ]);
  assert.deepEqual(
    a.map((r) => [r.elapsed / m, r.net / m]),
    [
      [30, 22],
      [8, 8],
    ],
  );
});
test("dezelfde taxatie, pauze en nawerk tellen een keer", () => {
  const a = allocate([
    block("Taxatie", "A", 0, 60),
    block("Telefoon", "B", 5, 8),
    block("Nawerk", "C", 13, 3),
    block("Pauze", "D", 28, 2),
  ]);
  assert.deepEqual(
    a.map((r) => r.net / m),
    [47, 8, 3, 0],
  );
});
test("rekencontrole op 200 overlappende blokken", () => {
  const a = allocate(
    Array.from({ length: 200 }, (_, i) =>
      block(i % 2 ? "Taxatie" : "Reistijd", String(i), i, 1 + (i % 19)),
    ),
  );
  const stop = Math.max(...a.map((v) => v.end));
  assert.equal(
    a.reduce((sum, r) => sum + r.net, 0),
    stop - start,
  );
});
test("alleen de actieve eigenaar", () => {
  assert.ok(ownerAllowed("a", "a", true));
  assert.ok(!ownerAllowed("b", "a", true));
  assert.ok(!ownerAllowed("a", "a", false));
  assert.ok(!ownerAllowed(undefined, undefined, true));
});
test("Nederlandse dagen en 21 uur, ook zomer- en wintertijd", () => {
  for (const d of ["2026-03-29", "2026-10-25", "2026-06-07", "2027-01-02"]) {
    const limit = +amsterdamTime(d, 1260),
      valid = {
        ...track,
        limit,
        start: limit - m,
        points: [{ ...point(0), t: limit - 1 }],
      };
    assert.ok(validTrack(valid, limit + 2 * m));
    assert.equal(dayOf(limit), d);
    assert.ok(
      !validTrack({ ...valid, points: [{ ...point(0), t: limit }] }, limit + m),
    );
  }
  assert.ok(!validDay("2026-02-31"));
  assert.ok(!validDay("onbekend"));
});
test("gps blijft binnen segment, geen slechte of omgekeerde punten", () => {
  assert.ok(validTrack(track, start + 2 * m));
  for (const pt of [
    point(-1),
    point(4),
    point(1, 101),
    { ...point(1), accuracy: 101 },
  ])
    assert.ok(!validTrack({ ...track, points: [pt] }, start + 2 * m));
  assert.ok(!validTrack({ ...track, end: start + 1 }, start + 2 * m));
  assert.ok(
    !validTrack({ ...track, points: [point(1), point(0)] }, start + 2 * m),
  );
  assert.ok(!validBlock(block("Verkoop", "x", 0, 10), day, start + 8 * m));
});
test("geen fictieve rit over een gps-gat", () => {
  assert.equal(journeys(track).length, 1);
  assert.equal(
    journeys({ ...track, points: [point(0), point(22, 51.89)] }).length,
    0,
  );
});
test("automatische rust, gps-uitloop begrensd en vertrek", () => {
  assert.equal(visitUntil(visit, start, []), visit.end);
  assert.equal(
    visitUntil(visit, start + 25 * m, [
      point(1),
      point(5, 51.9),
      point(6, 51.91),
    ]),
    0,
  );
  assert.equal(visitUntil(visit, visit.end, []), 0);
  assert.equal(
    visitUntil(visit, start + 15 * m, [point(14, 51.9), point(15, 51.91)]),
    0,
  );
  assert.equal(visitUntil(visit, start + 59 * m, [point(59)]), start + 60 * m);
  assert.equal(visitUntil(visit, start + 60 * m, [point(60)]), 0);
  assert.equal(visitUntil({ ...visit, skip: true }, start, [point(0)]), 0);
});
test("focus en twee aansluitende afspraken laten geen gat", () => {
  const second = { ...visit, start: visit.end, end: visit.end + 30 * m };
  assert.equal(
    quietUntil(visit.end, start + 45 * m, [visit, second], []),
    second.end,
  );
  assert.equal(quietUntil(start, start + 45 * m, [visit], []), start + 45 * m);
});
test("melding voor en na aanvang, vertraging vanaf afspraak", () => {
  assert.equal(viewHint(start, visit.end, start - 10 * m), "Over 10 min");
  assert.equal(viewHint(start, visit.end, start + 2 * m), "Nu bezig");
  assert.equal(notifyTime(start, 10), start + 10 * m);
});

test("stil tijdens reizen, vraag bij terugkeer, geen herinnering na Later", () => {
  const c = {
    id: "proef",
    start,
    end: 0,
    name: "",
    number: "",
    project: "",
    contact: true,
    checked: true,
    needsReview: true,
  };
  const base = {
    tracks: [track],
    active: "",
    alerts: [],
    suggestions: [],
    calls: [c],
  };
  assert.ok(moving([track], start + 2 * m));
  assert.equal(question(base, start + 2 * m), "");
  const arrived = { ...base, tracks: [{ ...track, end: start + 2 * m }] };
  assert.equal(question(arrived, start + 3 * m), "Hoe lang belde je?");
  assert.equal(
    question({ ...arrived, calls: [{ ...c, later: true }] }, start + 3 * m),
    "",
  );
  assert.equal(
    question(
      {
        ...arrived,
        calls: [],
        suggestions: [{ ...block("Taxatie", "A", 0, 15), later: true }],
      },
      start + 3 * m,
    ),
    "",
  );
});

test("Werkdag afsluiten raakt alleen een focusblok dat bij de stop actief was", () => {
  const end = start + 5 * m;
  const block = { changedAt: start, until: start + 45 * m };
  assert.ok(focusAppliesAtStop(block, end));
  assert.ok(focusAppliesAtStop({ until: block.until }, end));
  assert.equal(focusAppliesAtStop(undefined, end), false);
  assert.equal(focusAppliesAtStop({ until: 0 }, end), false);
  assert.equal(focusAppliesAtStop(block, block.until), false);
  assert.equal(
    focusAppliesAtStop({ ...block, changedAt: end + 1 }, end),
    false,
  );
  assert.equal(focusAppliesAtStop({ until: end + 45 * m + 1 }, end), false);
});

test("Een laat startverzoek van een oud scherm kan de stop niet terugdraaien", () => {
  const block = focusChange(undefined, 0, true, start);
  assert.deepEqual(block, { until: start + 45 * m, changedAt: start });
  const stopped = focusChange(block!, start, false, start + m);
  assert.deepEqual(stopped, { until: 0, changedAt: start + m });
  assert.equal(focusChange(stopped!, start, true, start + 2 * m), null);
  assert.equal(focusChange(stopped!, 0, true, start + 2 * m), null);
  assert.equal(focusChange(stopped!, undefined, true, start + 1), null);
  assert.equal(
    focusChange(stopped!, start + m, true, start + 2 * m)?.until,
    start + 47 * m,
  );
});

test("Mac en iPhone stoppen tijdelijke Focus, een latere keuze blijft staan", () => {
  const active = focusChange(undefined, 0, true, 1000)!;
  const stopped = focusAfterStop(active, 3000, 4000)!;
  assert.equal(stopped.until, 0);
  assert.equal(focusChange(stopped, 1000, true, 5000), null);
  assert.equal(
    focusAfterStop(focusChange(stopped, 4000, true, 5000)!, 3000, 6000),
    undefined,
  );
  assert.equal(focusAfterStop(stopped, 3000, 6000), undefined);
  const expired = focusAfterStop(active, active.until, active.until + 1)!;
  assert.equal(expired.until, 0);
  assert.equal(
    focusChange(expired, active.changedAt, true, active.until + 2),
    null,
  );
  const idle = focusAfterStop(undefined, 3000, 4000);
  assert.equal(focusChange(idle, 0, true, 5000), null);
});
