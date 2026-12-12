import { test } from "node:test";
import assert from "node:assert/strict";
import { generalPause } from "./hold";
import { earlierViewing, netInvoices, validOrigin } from "./source";
test("Verschil tussen afwijzing voor één huis en algemeen contactverzoek", () => {
  assert.equal(generalPause("Geen interesse"), false);
  assert.equal(generalPause("Niet meer bellen over deze woning"), false);
  assert.equal(generalPause("Geen contact meer"), true);
});
test("Aantoonbare eerdere kijkafspraak vereist juiste rol, ander dossier en eerdere datum", () => {
  const p = { id: "A", createdAt: new Date(2), owners: [1] };
  const a = {
    id: "1",
    agtype: "Bezichtiging",
    projectId: "B",
    mauticContactId: 1,
    agbegin: new Date(1),
    aginactive: false,
    agstatus: "Definitief",
  };
  assert.ok(earlierViewing(p, a));
  for (const patch of [
    { projectId: "A" },
    { projectId: null },
    { agtype: "Aankoopbezichtiging" },
    { mauticContactId: 2 },
    { agbegin: new Date(2) },
    { aginactive: true },
    { agstatus: "Geannuleerd" },
  ])
    assert.equal(earlierViewing(p, { ...a, ...patch }), false);
  assert.ok(!validOrigin({ channel: "Website", reason: "", evidence: "" }));
});
test("Alleen unieke facturen, creditbedragen negatief, betaaldatum verplicht", () => {
  const d = {
    debiteurenFactuurId: 1,
    status: "paid",
    amountExclCents: 10000,
    paidAt: new Date(),
    syncError: null,
  };
  assert.deepEqual(
    netInvoices([
      d,
      d,
      { ...d, debiteurenFactuurId: 2, paidAt: null, amountExclCents: -2000 },
      { ...d, debiteurenFactuurId: 3, status: "draft" },
    ]),
    { invoiced: 8000, paid: 10000, count: 2, excluded: 2 },
  );
});
