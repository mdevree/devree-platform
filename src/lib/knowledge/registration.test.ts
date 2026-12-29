import test from "node:test";
import assert from "node:assert/strict";
import {
  complete,
  addressOf,
  registered,
  sections,
  prefix,
  sender,
  chunks,
} from "./registration";
const r = {
  page: "a".repeat(32),
  modified: "2026-09-10",
  code: "T209999",
  dossier: "W1234AB12b_2",
  inspection: "2026-09-06",
  address: "Teststraat 12 B , 1234AB DORP",
  postcode: "1234 AB",
  validation: "12345678901234",
  year: 1970,
  kind: "woning",
  fields: Object.fromEntries(sections.map((s) => [s, "Tekst bij " + s])),
};
const body =
  "<p>Het rapport, Teststraat 12 b, 1234AB Dorp is door u gereedgemeld en digitaal ondertekend.</p> is onder nummer 12345678901234 bij het NWWI geregistreerd.";
const m = {
  subject: prefix + r.validation + " - " + r.address + " - referentie",
  receivedAt: new Date("2026-09-08"),
  projectId: "p",
  fromEmail: sender,
  matchScore: 100,
  matchStatus: "matched",
  archiveStatus: "archived",
  rawPayload: { textHtml: body },
};
test("Notion heeft alle onderdelen en adres, toevoeging en rapportnummer zijn consistent", () => {
  assert(complete(r));
  assert.equal(chunks(r).length, 12);
  assert.deepEqual(addressOf(r), { zip: "1234AB", city: "DORP" });
  for (const patch of [
    { postcode: "1234AC" },
    { dossier: "W1234AB12_2" },
    { address: "Teststraat 12 C, 1234AB Dorp" },
  ])
    assert.equal(addressOf({ ...r, ...patch }), null);
  for (const patch of [
    { inspection: "" },
    { code: "" },
    { fields: { ...r.fields, Indeling: "" } },
    { fields: { ...r.fields, Indeling: "a".repeat(2000) } },
  ])
    assert(!complete({ ...r, ...patch }));
});
test("Alleen een gearchiveerde NWWI-registratie met gelijke nummers en adres in onderwerp én HTML telt", () => {
  assert(registered(r, m));
  for (const patch of [
    { matchScore: 99 },
    { projectId: null },
    { archiveStatus: "pending" },
    { subject: prefix + r.validation },
    { subject: m.subject.replace("12 B", "12") },
    { fromEmail: "ander" },
    { receivedAt: new Date("2026-09-02") },
    { rawPayload: null },
    ...[
      "",
      body + body,
      body.replace("12345678901234", "12345678901235"),
      body.replace("12 b", "12"),
      body.replace("digitaal", "niet"),
    ].map((textHtml) => ({ rawPayload: { textHtml } })),
  ])
    assert(!registered(r, { ...m, ...patch }));
});
