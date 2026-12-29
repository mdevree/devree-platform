import test from "node:test";
import assert from "node:assert/strict";
import { choice, decrease, type Result } from "./searchSignals";
import { ready, nextStep } from "./searchReview";
import { decide } from "./decisions";
import { Stale } from "./work";
import { DAY } from "./moveRules";

const now = new Date("2026-12-29T11:00:00Z");
const before = (days: number) => new Date(+now - days * DAY);
const results: Result[] = [1, 2, 3].map((d) => ({
  exchangeObjectId: String(d),
  dateSent: before(5),
  dateViewed: before(d),
  searchResultStatus: "SENT",
  isLiked: null,
  dateContactFormClicked: null,
  objectPrice: 250000,
  matchingPercentage: 100,
}));
const ask = (body: string) => [
  { body, createdAt: before(21), direction: "INBOUND" },
];
const sample = {
  searcher: "voorbeeld",
  results,
  name: "Alex",
  messages: ask("Please let me know about other homes"),
  now,
};
test("English follows an incoming request and makes no budget assumption", () => {
  const c = choice(sample)!;
  assert.equal(c.weight, 5);
  assert.match(c.body, /Hello Alex/);
  assert.doesNotMatch(c.body, /price range|opened|viewed/);
  assert.match(
    choice({
      ...sample,
      messages: ask(
        "Please let me know about other homes in the same price range",
      ),
    })!.body,
    /similar price range/,
  );
  assert.equal(
    choice({
      ...sample,
      results: results.slice(0, 1),
      messages: [{ ...sample.messages[0], direction: "OUTBOUND" }],
    }),
    null,
  );
  assert.equal(
    choice({
      ...sample,
      results: results.map((r) => ({ ...r, dateSent: before(30) })),
    }),
    null,
  );
});
test("Objection, removed result, negative feedback and form action stop the suggestion", () => {
  for (const body of [
    "Stuur me geen andere woningen",
    "Please don't send other homes",
    "Niet meer benaderen",
  ])
    assert.equal(choice({ ...sample, messages: ask(body) }), null);
  for (const patch of [
    { dateContactFormClicked: before(1) },
    { isLiked: false },
    { searchResultStatus: "DELETED" },
  ])
    assert.equal(
      choice({ ...sample, results: results.map((r) => ({ ...r, ...patch })) }),
      null,
    );
});
test("Sale check is general even when another event is present", () => {
  const c = choice({
    ...sample,
    sale: { project: "p", when: before(10) },
    drop: {
      id: "a",
      address: "Test 7",
      price: 225000,
      old: 250000,
      day: "2026-12-21",
      visited: true,
    },
  })!;
  assert.equal(c.project, "p");
  assert.doesNotMatch(
    c.body,
    /Test|[0-9€]|gesproken|bekeken|bezocht|verkoop|budget/,
  );
});
test("One click, reloads or one day do not qualify for a service check", () => {
  const s = { ...sample, messages: [] };
  assert.equal(choice(s)?.weight, 1);
  assert.equal(choice({ ...s, results: results.slice(0, 1) }), null);
  assert.equal(
    choice({
      ...s,
      results: results.map((r) => ({ ...r, dateViewed: before(1) })),
    }),
    null,
  );
  assert.equal(
    choice({
      ...s,
      results: results.map((r) => ({ ...r, exchangeObjectId: "1" })),
    }),
    null,
  );
});
test("Price drop uses the last change and refuses incomplete chronology", () => {
  const raw =
    "Prijsverloop Aangemeld voor (Koop) € 290.000,- op 01-10-2026 Gewijzigd naar (Koop) € 270.000,- op 03-12-2026 Gewijzigd naar (Koop) € 260.000,- op 20-12-2026";
  assert.deepEqual(decrease(raw, 260000), {
    old: 270000,
    price: 260000,
    day: "2026-12-20",
  });
  for (const r of [
    raw.replace("270.", "260."),
    raw.replace("270.", "250."),
    raw.replace("20-12", "02-12"),
    raw.replace("20-12", "33-12"),
    raw.replace("270.000", "onbekend"),
  ])
    assert.equal(decrease(r, 260000), null);
  assert.equal(decrease(raw, 270000), null);
});
test("Daily schedule observes Amsterdam summer and winter time", () => {
  assert.ok(ready(undefined, new Date("2026-12-29T07:00Z")));
  assert.ok(!ready(undefined, new Date("2026-12-29T06:59Z")));
  assert.ok(ready(undefined, new Date("2026-07-12T06:00Z")));
  assert.ok(!ready(before(0.2), now));
  assert.ok(ready(before(1), now));
});
test("Independent versioned approval is required for copying, no generic office command", () => {
  const row = { version: 3, state: "signaal", body: "test" },
    d = { version: 3, body: "test", cmd: "akkoord" };
  assert.throws(() => nextStep(row, d), Stale);
  assert.throws(() => nextStep(row, { ...d, cmd: "kopiëren" }), Stale);
  assert.throws(
    () => nextStep(row, { ...d, checked: true, body: "anders" }),
    Stale,
  );
  assert.throws(
    () => nextStep(row, { ...d, checked: true, version: 2 }),
    Stale,
  );
  assert.equal(nextStep(row, { ...d, checked: true }), "akkoord");
  const approved = { ...row, state: "akkoord" };
  assert.equal(
    nextStep(approved, { ...d, cmd: "bewaren", body: "wijziging" }),
    "signaal",
  );
  assert.equal(nextStep(approved, { ...d, cmd: "kopiëren" }), "akkoord");
  assert.throws(
    () => nextStep({ ...row, state: "afgehandeld" }, { ...d, cmd: "bewaren" }),
    Stale,
  );
  assert.throws(
    () => decide({ ...row, kind: "zoekadvies" }, "goedkeuren", row.body),
    Stale,
  );
});
test("An alternative needs measured improvement and later delivery", async () => {
  const { improved } = await import("./searchSignals");
  assert.equal(improved("bedrooms", 3, 2, 3), "slaapkamers");
  assert.equal(improved("living_space", 95, 90, null), null);
  assert.equal(improved("bedrooms", 3, 3, 4), null);
  const s = { ...sample, messages: [], results: results.slice(0, 1) };
  const alternativeMatch = {
    feature: "slaapkamers",
    object: "1",
    when: before(7),
  };
  assert.equal(choice({ ...s, alternativeMatch })?.weight, 3);
  assert.equal(
    choice({
      ...s,
      alternativeMatch: { ...alternativeMatch, when: before(2) },
    }),
    null,
  );
});
