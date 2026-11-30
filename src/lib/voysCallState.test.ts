import assert from "node:assert/strict";
import test from "node:test";
import { keepStoredCall } from "./voysCallState";

test("een late of herhaalde Voys-melding heropent een afgerond gesprek niet", () => {
  for (const status of ["created", "ringing", "in-progress", "ended", "unknown"]) {
    assert.equal(keepStoredCall("ended", status), true);
  }
  assert.equal(keepStoredCall("in-progress", "ringing"), true);
  assert.equal(keepStoredCall("ringing", "created"), true);
});

test("een eindmelding kan de eerste gebeurtenis zijn en tussenstappen mogen ontbreken", () => {
  assert.equal(keepStoredCall("unknown", "ended"), false);
  assert.equal(keepStoredCall("created", "in-progress"), false);
  assert.equal(keepStoredCall("ringing", "ended"), false);
});
