import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { resolveContact, verifyContact, checkWrite } from "./contactSaveRules";

const map = vm.runInNewContext(fs.readFileSync("n8n/lib/realworks-contact-map.js", "utf8") + "\nmapRealworksContact");
function plan(body: Record<string, string>, existing?: Record<string, string>) {
  const { json } = map({ rcode: "123", lastname: "Proef", ...body })[0];
  const contacts = existing ? [{ id: 5, fields: { all: { realworks_code: "123", ...existing } } }] : [];
  const result = resolveContact(json, [{ statusCode: 200, body: { total: contacts.length, contacts } }], ["mobile", "phone", "realworks_code"]);
  assert.equal(result.status, "ready");
  return result;
}

test("Tel. thuis wordt herkend als mobiel of vast en blijft intern", () => {
  const mobile = plan({ tel2: "06-12345678" });
  assert.deepEqual(mobile.fields, { mobile: "+31612345678", realworks_code: "123" });
  assert.equal(mobile.homeField, "mobile");
  assert.equal(plan({ tel2: "0032 456789123" }).fields.phone, "+32456789123");
  assert.equal(plan({ tel2: "onbekend" }).homeSkipped, "invalid");
  assert.equal(plan({ tel2: "0181 123456" }).fields.phone, "+31181123456");
  assert.equal(plan({ tel2: "00316 12345678", tel1: "0101234567" }).fields.mobile, "+31612345678");
  assert.equal(plan({ tel2: "0612345678" }, { mobile: "0687654321" }).fields.phone, "+31612345678");
  assert.equal(plan({ tel2: "0612345678" }, { mobile: "+31612345678" }).homeField, undefined);
  assert.equal(plan({ tel2: "0612345678" }, { mobile: "0687654321", phone: "0101234567" }).homeField, undefined);
  assert.equal(plan({ tel2: "0101234567", tel1: "0107654321" }).fields.phone, "0107654321");
});

test("telefoon wordt na opslag inhoudelijk teruggelezen", () => {
  const p = plan({ tel2: "06-12345678" });
  const reply = (mobile: string) => ({ statusCode: 200, body: { contact: { id: 7, fields: { all: { ...p.fields, mobile } } } } });
  const result = checkWrite(reply(""), p);
  assert.equal(result.status, "written");
  assert.equal(verifyContact(reply(""), result).status, "error");
  assert.equal(verifyContact(reply("06 12345678"), result).status, "ok");
});
