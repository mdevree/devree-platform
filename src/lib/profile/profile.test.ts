import test from "node:test";
import assert from "node:assert/strict";
import {
  numberKey,
  makeRegistry,
  resolveCaller,
  renderBriefing,
} from "./briefing";
import {
  sameProfile,
  unchangedSince,
  preferenceHistory,
  readProfile,
} from "./preserve";

const now = Date.parse("2026-12-24T11:00:00Z");
const ring = {
  timestamp: new Date(now).toISOString(),
  callId: "demo-1",
  callerNumber: "0611111111",
  destinationNumber: "0181611919",
};
test("Dutch peers and candidate counts, fail closed for aliases", () => {
  for (const n of [
    "06 11111111",
    "+31 6 11111111",
    "0031611111111",
    "31611111111",
  ])
    assert.equal(numberKey(n), numberKey(ring.callerNumber));
  for (const n of ["+44 6 11111111", "hidden", "202", ""])
    assert.equal(numberKey(n), null);
  const row = { contact_id: 52, valid: 1, restricted: 0 };
  assert.equal(resolveCaller([{ ...row, contact_id: BigInt(52) }]), 52);
  assert.equal(resolveCaller([]), "unknown");
  assert.equal(resolveCaller([row, row]), "shared");
  assert.equal(resolveCaller([{ ...row, valid: 0 }]), "unknown");
  assert.equal(resolveCaller([row], 23), "unknown");
  assert.equal(resolveCaller([row], 52), 52);
});
test("Simultaneous calls, expiry, out of order end and retry", () => {
  const state = makeRegistry();
  assert.equal(state.start({ ...ring, destinationNumber: "202" }, now), false);
  assert.equal(state.start(ring, now + 40000), false);
  assert.equal(state.start(ring, now), true);
  assert.equal(state.start(ring, now), false);
  assert.equal(
    state.start(
      { ...ring, callId: "two", destinationNumber: "+31103076134" },
      now,
    ),
    true,
  );
  state.finish(ring.callId, now + 1);
  assert.equal(state.start(ring, now + 2), false);
  assert.equal(state.current(ring.callId, now + 2), null);
  assert.equal(state.current("two", now + 2)?.callId, "two");
  assert.equal(state.current("two", now + 36000), null);
});
test("Neutral meeting label, Dutch timezone, no free text or sensitive details", () => {
  const e = {
    upcoming: { agtype: "Geheim", agbegin: new Date(now) },
    previous: null,
    searching: true,
    restricted: true,
    lastMessage: new Date(now),
    lastCall: null,
  };
  const lines = renderBriefing(e);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /beperkingen/);
  assert.match(lines[1], /12:00/);
  assert.doesNotMatch(lines.join(" "), /Geheim/);
  assert.deepEqual(
    renderBriefing({
      ...e,
      restricted: false,
      searching: false,
      lastMessage: null,
      upcoming: null,
    }),
    [],
  );
});
test("Stale editor, removed keys, readback and invalid JSON", () => {
  const old = '{"custom":{"keep":true},"actuele_woonvoorkeuren":[1,2,3]}';
  assert.equal(unchangedSince(old, old, old), true);
  assert.equal(unchangedSince(null, old, old), false);
  assert.equal(unchangedSince(old, old, "{}"), false);
  assert.equal(unchangedSince(old, old, old.replace("1,2,3", "1")), false);
  for (const raw of ["null", "1", "[]", "{"])
    assert.throws(() => readProfile(raw));
  assert.equal(
    sameProfile(old, readProfile(old.replace("true", "false"))),
    false,
  );
});
test("WhatsApp source is reused across mirrors, conflicting versions blocked", () => {
  const value = {
    messageId: "a",
    sourceText: "liefst een tuin",
    source: "manual",
    receivedAt: new Date(now).toISOString(),
    preferences: [],
  };
  assert.equal(preferenceHistory([value], [value], [value]).size, 1);
  assert.throws(() =>
    preferenceHistory([value], [{ ...value, sourceText: "something else" }]),
  );
  assert.throws(() => preferenceHistory({}));
});

import { editorValue } from "./editor";
test("Editor retains strings, nulls and full nested structures", () => {
  const base = '{"note":"123","data":{"a":42},"empty":null}';
  const raw = { note: "123", data: '{"a":42}', empty: "" };
  assert.deepEqual(editorValue(base, JSON.parse(base), raw), JSON.parse(base));
  for (const data of ["text", "{}", "[]", "null"])
    assert.throws(() => editorValue(base, JSON.parse(base), { ...raw, data }));
});
test("Gecontroleerd onderwerp met datum, later e-mailcontact en geen vrije tekst", () => {
  const e = {
    upcoming: null,
    previous: null,
    searching: false,
    restricted: false,
    lastMessage: null,
    lastCall: new Date(now),
    mail: new Date(now + 10000),
    reviewed: { topic: "Bieding", check: true },
  };
  assert.match(renderBriefing(e)[0], /Bieding.*controlepunt/);
  assert.match(renderBriefing(e)[1], /E-mail geregistreerd/);
  for (const topic of ["Meerdere dossiers", "Vrije tekst", "Overig"]) {
    assert.ok(
      !renderBriefing({ ...e, reviewed: { topic, check: true } })
        .join(" ")
        .includes(topic),
    );
  }
});
