import { test } from "node:test";
import assert from "node:assert/strict";
import {
  macGroups,
  suggestValuationContext,
  selectedMeasurements,
} from "./context";
import { minute, type Block, type DayCall } from "./core";
const s = 60 * minute,
  b: Block = {
    id: "mac-1",
    start: s,
    end: s + minute,
    project: "",
    work: "Overig",
    source: "Mac",
  };
const event = { at: s, workStart: 1, project: "", work: "Overig" };
const period = { start: 1, limit: 2 * s };
const call = {
  ...b,
  start: s + 2 * minute,
  end: s + 3 * minute,
  id: "call-1",
  project: "A",
  call: "1",
  work: "Telefoon",
};
function run(
  anchors: Block[],
  options: {
    calls?: DayCall[];
    periods?: (typeof period)[];
    extra?: (typeof event)[];
    proposal?: Block;
  } = {},
) {
  const row = { ...(options.proposal || b) };
  suggestValuationContext(
    [row],
    anchors,
    options.calls || [],
    [event, ...(options.extra || [])],
    options.periods || [period],
    new Set(["A"]),
  );
  return row;
}
test("Gekoppeld gesprek of bevestigde taxatie stelt alleen gemeten tijd voor", () => {
  for (const a of [call, { ...call, work: "Taxatie", call: undefined }]) {
    const r = run([a]);
    assert.equal(r.project, "A");
    assert.equal(r.work, "Taxatie");
    assert.equal(r.start, b.start);
    assert.equal(r.end, b.end);
  }
});
test("Geen gok bij conflict, onbekende beller, pauze of andere werkperiode", () => {
  const unknown = {
    ...call,
    contact: false,
    number: "",
    name: "",
    needsReview: true,
    checked: true,
    end: 0,
  };
  assert.deepEqual(run([call], { calls: [unknown] }), b);
  assert.deepEqual(run([call, { ...call, project: "B" }]), b);
  assert.deepEqual(run([call], { extra: [{ ...event, project: "B" }] }), b);
  assert.deepEqual(run([call, { ...call, work: "Pauze" }]), b);
  assert.deepEqual(
    run([call], { periods: [period, { ...period, start: s + minute }] }),
    b,
  );
  assert.deepEqual(
    run([{ ...call, start: s + 15 * minute, end: s + 16 * minute }]),
    b,
  );
  assert.deepEqual(run([{ ...call, project: "B" }]), b);
  assert.deepEqual(run([]), b);
  const manual = { ...b, project: "B" };
  assert.deepEqual(run([call], { proposal: manual }), manual);
});

test("Samen opslaan behoudt gemeten grenzen, weigert nieuwe, dubbele, uitgestelde of gewijzigde metingen", () => {
  const a = { ...b, project: "A" };
  const other = {
    ...a,
    id: "mac-2",
    start: b.end + minute,
    end: b.end + 2 * minute,
  };
  const rows = [a, other];
  const result = selectedMeasurements(rows, "A", [a]);
  assert.equal(result?.length, 1);
  assert.equal(result?.[0].end, a.end);
  assert.equal(result?.[0].work, "Taxatie");
  for (const bad of [
    [],
    [a, a],
    [{ ...a, end: other.end }],
    [{ ...a, id: "missing" }],
  ])
    assert.equal(selectedMeasurements(rows, "A", bad), null);
  assert.equal(selectedMeasurements([{ ...a, later: true }], "A", [a]), null);
  assert.equal(selectedMeasurements(rows, "B", [a]), null);
});

test("Na bevestiging tijdens het werken blijven de volgende zestien minuten zichtbaar", () => {
  const events = Array.from({ length: 6 }, (_, i) => ({
    ...event,
    at: s + 4 * minute * i,
  }));
  const initial = macGroups(
    events.slice(0, 2),
    [period],
    s + 4 * minute,
    [],
    [],
  );
  const later = macGroups(events, [period], s + 21 * minute, [], initial);
  assert.equal(later.length, 2);
  assert.equal(later[0].end, s + 4 * minute);
  assert.equal(later[1].start, later[0].end);
  assert.equal(later[1].end - later[1].start, 16 * minute);
  assert.notEqual(later[0].id, later[1].id);
});
