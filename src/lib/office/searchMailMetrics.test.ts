import test from "node:test";
import assert from "node:assert/strict";
import { mailStart, linkMail, mailTotals } from "./searchMailMetrics";
const receipt = {
  id: "a",
  updatedAt: new Date(mailStart + 1000),
  contactId: 99,
  proof: true,
};
const stat = {
  stat_id: BigInt(100),
  contact_id: BigInt(99),
  sent_at: new Date(mailStart),
  raw_open: BigInt(1),
  raw_click: BigInt(1),
  failed: 0,
  possible_click: BigInt(1),
  possible_open: BigInt(0),
};
test("Mautic matches one actual send and counts a click independently of an inferred opening", () => {
  const mail = linkMail([receipt], [stat]).get("a");
  assert.deepEqual(mail, {
    status: "gemeten",
    opening: "onzeker",
    click: "mogelijk",
  });
  const counts = mailTotals([{ mail }, {}]);
  assert.equal(counts.total, 1);
  assert.equal(counts.opening.possible, 0);
  assert.equal(counts.opening.excluded, 1);
  assert.equal(counts.click.possible, 1);
});
test("no attribution for missing proof, wrong contact, late match, duplicate receipt or duplicate statistics", () => {
  for (const cases of [
    linkMail([receipt], null),
    linkMail([{ ...receipt, proof: false }], [stat]),
    linkMail([receipt], [{ ...stat, contact_id: BigInt(12) }]),
    linkMail([receipt], [{ ...stat, sent_at: new Date(mailStart + 200000) }]),
    linkMail([receipt], [stat, { ...stat, stat_id: BigInt(101) }]),
    linkMail([receipt, { ...receipt, id: "other" }], [stat]),
  ])
    assert.equal(cases.get("a")?.status, "onbekend");
});
test("historical BCC and delivery failure excluded even when there were later hits", () => {
  const old = linkMail(
    [receipt],
    [{ ...stat, sent_at: new Date(mailStart - 1) }],
  ).get("a");
  const failed = linkMail([receipt], [{ ...stat, failed: 1 }]).get("a");
  const missing = linkMail([receipt], []).get("a");
  const quiet = linkMail(
    [receipt],
    [{ ...stat, raw_open: BigInt(0), raw_click: BigInt(0) }],
  ).get("a");
  const t = mailTotals([old, failed, missing, quiet].map((mail) => ({ mail })));
  assert.deepEqual(
    [
      t.total,
      t.older,
      t.failed,
      t.unknown,
      t.measured,
      t.click.possible,
      t.opening.possible,
    ],
    [4, 1, 1, 1, 1, 0, 0],
  );
});
