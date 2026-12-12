import test from "node:test";
import assert from "node:assert/strict";
import { attachMail } from "./proposalMail";
import type { ProposalWatch } from "./proposalWatch";

const watch: ProposalWatch = {
  checkedAt: "2026-12-10T00:00:00Z", fresh: true, sourceAt: null,
  items: [{ projectId: "p", proposalId: "r", address: "Voorbeeldstraat 1",
    createdAt: "2026-12-04T00:00:00Z", expiresAt: null, expired: false,
    state: "none", blockers: [], evidence: [], reason: "" }],
};
const signal = { proposalId: "r", receivedAt: "2026-12-09T12:35:01Z", kind: "verify_sender", body: "privé" };
const snapshot = { checkedIds: ["r"], checkedAt: watch.checkedAt, signals: [signal] };

test("E-mail vereist een gecontroleerde actuele offerte en geeft alleen de minimale gegevens terug", () => {
  const result = attachMail(watch, snapshot);
  assert.deepEqual(result.items[0].mailSignal, {kind: "verify_sender", receivedAt: "2026-12-09T12:35:01.000Z"});
  assert.equal(attachMail(watch, {...snapshot, checkedIds: []}).mailCheckedAt, null);
  assert.equal(attachMail({...watch,items:[{...watch.items[0],linkConflict:true}]}, snapshot).items[0].mailSignal, undefined);
  assert.equal(watch.items[0].mailSignal, undefined);
});

test("Geen signaal bij foutieve tijd, oude link, ongeldige invoer of afwijkend type", () => {
  for (const patch of [{proposalId:"oud"},{receivedAt:"onbekend"},{receivedAt:"2026-12-02T00:00:00Z"},
    {receivedAt:"2026-12-11T00:00:00Z"},{kind:"cancel"}]) {
    assert.equal(attachMail(watch,{...snapshot,signals:[{...signal,...patch}]}).items[0].mailSignal, undefined);
  }
  for(const entry of [null, {}, "niet leesbaar", {...snapshot, checkedAt:"2030-01-01"}]) {
    assert.equal(attachMail(watch,entry).mailCheckedAt, undefined);
  }
});
