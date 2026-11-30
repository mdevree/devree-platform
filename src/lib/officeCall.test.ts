import assert from "node:assert/strict";
import test from "node:test";
import { officeCallKey } from "./officeCall";

test("kantoorhistorie vereist twee geregistreerde nummers en dezelfde richting", () => {
  const local = officeCallKey("inbound", "06-12345678", "010 1234567");
  assert.ok(local);
  assert.equal(officeCallKey("inbound", "+31 6 12345678", "0031101234567"), local);
  assert.notEqual(officeCallKey("outbound", "06-12345678", "0101234567"), local);
  assert.notEqual(officeCallKey("inbound", "0612345679", "0101234567"), local);
  assert.notEqual(officeCallKey("inbound", "0101234567", "0612345678"), local);
  assert.equal(officeCallKey("inbound", "", "0101234567"), null);
  assert.equal(officeCallKey("inbound", "unknown0612345678", "0101234567"), null);
});
