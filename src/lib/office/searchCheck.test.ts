import test from "node:test";
import assert from "node:assert/strict";
import {
  checkKey,
  checkDraft,
  dateStep,
  logStep,
  hasContact,
} from "./searchCheck";
import { DAY } from "./moveRules";
import { Stale } from "./work";
import { nextStep } from "./searchReview";
const at = new Date("2026-12-29T13:00Z");
test("Bind the check to one recipient, search and relation", () => {
  const key = checkKey(1, "S", "R", "test@example.org");
  assert.equal(key, checkKey(1, "S", "R", " Test@Example.org "));
  for (const other of [
    checkKey(2, "S", "R", "test@example.org"),
    checkKey(1, "T", "R", "test@example.org"),
    checkKey(1, "S", "B", "test@example.org"),
    checkKey(1, "S", "R", "other@example.org"),
  ])
    assert.notEqual(key, other);
  assert.doesNotMatch(key, /@/);
});
test("Use a verified formal name in service checks", () => {
  assert.match(
    checkDraft("meneer Van Dijk", "Hoe gaat het met uw zoektocht?"),
    /^Geachte heer Van Dijk,/,
  );
  assert.match(
    checkDraft("mevrouw De Wit", "Is uw zoekopdracht nog actueel?"),
    /^Geachte mevrouw De Wit,/,
  );
  for (const args of [
    ["Alex", "Is uw zoektocht gelukt?"],
    ["mevrouw De Wit", "Zoek je nog?"],
  ])
    assert.throws(() => checkDraft(args[0], args[1]), Stale);
});
test("Separate clock for second attempt, no escalation on draft, skipped or uncertain", () => {
  for (const [state, n] of [
    ["reactietermijn", 14],
    ["na_poging", 30],
  ] as const) {
    assert.equal(dateStep(state, at, new Date(+at + n * DAY - 1)), false);
    assert.equal(dateStep(state, at, new Date(+at + n * DAY)), true);
  }
  for (const state of [
    "signaal",
    "verzenden",
    "onzeker",
    "overgeslagen",
    "afgehandeld",
    "kanaalcheck",
    "dossiercheck",
  ])
    assert.ok(!dateStep(state, at, new Date(+at + 365 * DAY)));
});
test("Manual second channel only once and no send or deletion from a review", () => {
  const row = { version: 2, state: "kanaalcheck", body: "controle" },
    d = { cmd: "gebeld_geen_gehoor", version: 2, checked: true };
  assert.equal(logStep(row, d), "na_poging");
  assert.equal(logStep(row, { ...d, cmd: "whatsapp_handmatig" }), "na_poging");
  for (const patch of [
    { cmd: "versturen" },
    { cmd: "gestopt_in_realworks" },
    { version: 1 },
    { checked: false },
  ])
    assert.throws(() => logStep(row, { ...d, ...patch }), Stale);
  for (const state of [
    "na_poging",
    "eindcontrole",
    "dossiercheck",
    "reactietermijn",
  ]) {
    assert.throws(() => logStep({ ...row, state }, d), Stale);
    assert.throws(
      () =>
        nextStep({ ...row, state }, { ...d, cmd: "versturen", body: "tekst" }),
      Stale,
    );
  }
  assert.equal(
    logStep(
      { ...row, state: "eindcontrole" },
      { ...d, cmd: "gestopt_in_realworks" },
    ),
    "extern_gestopt",
  );
});
test("Ignore only the recorded attempt, retain any earlier or later reply", () => {
  const t = +at + 15 * DAY,
    attempt = { at: t, channel: "wa" },
    event = { at: t - 1000, channel: "wa" };
  assert.ok(!hasContact(at, 0, [event], attempt));
  assert.ok(hasContact(at, 0, [event]));
  assert.ok(hasContact(at, t - 2000, [event], attempt));
  assert.ok(hasContact(at, t + DAY, [event], attempt));
  assert.ok(hasContact(at, 0, [event, event], attempt));
  assert.ok(hasContact(at, 0, [{ ...event, channel: "tel" }], attempt));
  assert.ok(hasContact(at, 0, [{ ...event, at: t - DAY }], attempt));
  assert.ok(hasContact(at, NaN, [], attempt));
});
