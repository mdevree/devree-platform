import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { recoveryPerson, decideRecovery } from "./agendaRecovery";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const address = "Voorbeeldstraat 1";
const e = {
  systemid: 12,
  code: "123",
  relationId: "456",
  type: "Bestaande Bouw",
  kind: "P",
  start: "",
  end: "",
  html: [
    "<b>Bestaande Bouw: " + address + "</b>",
    address,
    "Definitief",
    "Locatie: " + address,
    "Mevrouw J. de Test",
    "Mobiel: +31600000000",
    "Email: 'j@example.invalid'",
  ].join("\n<br>\n"),
};
const f = recoveryPerson(e, address)!;
const hash = (v: string) =>
  createHash("sha256").update(v.toLowerCase()).digest("hex");
const c = {
  contact_id: 32,
  stamp: "x",
  permitted: 1,
  first_key: hash("J."),
  last_key: hash("de Test"),
  mobile_key: hash("600000000"),
  phone_key: null,
  email_key: hash("j@example.invalid"),
  code_key: null,
  sid_key: null,
};
test("alleen eenduidige persoonssecties, ook bij een korte taxatieheader", () => {
  assert.equal(f.realworks_code, "123");
  assert.equal(f.systemid, "456");
  const tax = {
    ...e,
    type: "Taxatie",
    html: e.html.replace(
      "<b>Bestaande Bouw: " + address + "</b>\n<br>\n" + address,
      "<b>" + address + "</b>",
    ),
  };
  assert.deepEqual(recoveryPerson(tax, address), f);
  for (const patch of [
    { type: "Bezichtiging" },
    { kind: "B" },
    { code: "" },
    { relationId: "0" },
    { html: e.html.replace("j@", "info@") },
    { html: e.html.replace("Mobiel:", "Telefoon:") },
    { html: e.html + "<br>Email: a@b.test" },
    { html: e.html.replace("Definitief", "Voorlopig") },
  ]) {
    assert.equal(recoveryPerson({ ...e, ...patch }, address), undefined);
  }
  assert.equal(recoveryPerson(e, address + "a"), undefined);
});
test("gedeelde of op andere wijze bekende identiteit blokkeert aanmaak en overschrijven", () => {
  assert.equal(decideRecovery(f, []), "create");
  assert.equal(decideRecovery(f, [c]), "appointment");
  const primary = { ...c, sid_key: hash("456"), code_key: hash("123") };
  assert.equal(decideRecovery(f, [primary]), "exact");
  assert.equal(decideRecovery(f, [primary, c]), "review");
  for (const patch of [
    { permitted: 0 },
    { mobile_key: null },
    { first_key: null },
    { email_key: null },
    { sid_key: hash("456") },
    { code_key: hash("789"), sid_key: hash("876") },
  ]) {
    assert.equal(decideRecovery(f, [{ ...c, ...patch }]), "review");
  }
});
test("de aparte daglezing verwerkt alleen het gevraagde nummer, geen privé, bedrijf of ander personeelslid", async () => {
  const callbacks: Array<(ev: unknown) => Promise<void>> = [];
  const sent: unknown[] = [];
  const win = {
    addEventListener: (_: string, cb: (typeof callbacks)[number]) =>
      callbacks.push(cb),
  };
  const origin = "https://crm.realworks.nl";
  const row = {
    systemid: e.systemid,
    agrcode: e.code,
    relation_relationid: e.relationId,
    agtype: e.type,
    agrtype: "P",
    agstatus: "Definitief",
    employee_employeeid: 756270,
    aginactive: false,
    viewing_block: false,
    html_content: e.html,
    agbegin: "06-01-2027 10:00:00",
    agend: "06-01-2027 11:00:00",
  };
  const rows = [
    row,
    { ...row, systemid: 13, agprive: true },
    { ...row, systemid: 14, agrtype: "B" },
    { ...row, systemid: 15, employee_employeeid: 999 },
    { ...row, systemid: 16, agrcode: "678" },
  ];
  const pending = rows.map((r) => ({
    ...e,
    systemid: r.systemid,
    at: "2027-01-06T09:00:00Z",
  }));
  vm.runInNewContext(
    readFileSync(
      new URL("../../browserext/viewing-contact-bridge.js", import.meta.url),
      "utf8",
    ),
    {
      window: win,
      URLSearchParams,
      AbortSignal,
      chrome: {
        runtime: {
          sendMessage: async (msg: { type: string; row?: unknown }) => {
            if (msg.type === "AGENDA_RECOVERY_PENDING") return { pending };
            sent.push(msg.row);
          },
        },
      },
      fetch: async (url: string, opts: { body: URLSearchParams }) => {
        assert.equal(
          url,
          origin + "/servlets/objects/rela.agenda/searchAgendaDay",
        );
        assert.equal(opts.body.get("fromdate"), "06-01-2027");
        return Response.json(rows);
      },
    },
  );
  const event = {
    source: win,
    origin,
    data: { type: "REALWORKS_AGENDA", meta: { employees: "10000,10001" } },
  };
  for (const fn of callbacks) {
    await fn({ ...event, origin: "https://other.invalid" });
    await fn(event);
    await fn(event);
  }
  assert.equal(sent.length, 1);
  assert.equal((sent[0] as typeof row).systemid, e.systemid);
});
