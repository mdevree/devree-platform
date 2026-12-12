import assert from "node:assert/strict";
import { test } from "node:test";
import { delta } from "./audit";
import { localInstant, midnight } from "./time";
import { mayRelease, proposalNeedsAttention, visiblePurposes } from "./draft";
test("Toestemming is gebonden aan de acteur, status en actuele versie", () => {
  const updatedAt = new Date();
  const d = { updatedAt, reviewedBy: "a", sentAt: null, status: "approved" };
  assert.ok(mayRelease(d, "a", updatedAt));
  for (const status of [
    "draft",
    "sending",
    "uncertain",
    "rejected",
    "failed",
    "sent",
  ])
    assert.ok(!mayRelease({ ...d, status }, "a", updatedAt));
  assert.ok(!mayRelease(d, "a", new Date(+updatedAt - 1)));
  assert.ok(!mayRelease(d, null, updatedAt));
  assert.ok(!mayRelease({ ...d, sentAt: new Date() }, "a", updatedAt));
  assert.deepEqual(visiblePurposes(null), {
    purpose: { notIn: ["zoekmelding", "bezichtiging_followup_persoonlijk"] },
  });
});
test("Kantoor gebruikt Amsterdamse kalenderdagen met beide klokwisselingen", () => {
  for (const [date, h] of [
    ["2026-03-29", 23],
    ["2026-10-25", 25],
  ] as const) {
    const now = new Date(date);
    assert.equal(+midnight(now, 1) - +midnight(now), h * 3600000);
    assert.equal(localInstant(date + "T02:30"), null);
  }
  assert.equal(localInstant("2026-02-31T12:00"), null);
});
test("Log alleen gewijzigde zakelijke velden", () => {
  assert.deepEqual(
    delta(
      "concept",
      { body: "abc", status: "draft" },
      { body: "def", status: "draft", password: "x" },
    ),
    { body: { van: "abc", naar: "def" } },
  );
});
test("Openen en verlopen geeft geen nieuwe acquisitieactie", () => {
  const n = new Date();
  assert.equal(proposalNeedsAttention("OPEN", "LEAD", null, n), false);
  assert.equal(proposalNeedsAttention("ERROR", "LEAD", n, n), false);
  assert.equal(
    proposalNeedsAttention("ACCEPTED", "LIVE_FUNDA", null, n),
    false,
  );
  assert.equal(
    proposalNeedsAttention("ACCEPTED", "OFFERTE_VERSTUURD", n, n),
    true,
  );
});
