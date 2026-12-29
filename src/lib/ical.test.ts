import test from "node:test";
import assert from "node:assert/strict";
import { parseFeed, accepts, compareSlot, type Slot } from "./ical";
import { uniqueCodes, valuationMatch } from "./agendaProject";
import { inspectCalendar } from "./icalOffice";
const at = Math.floor(Date.now() / 1000);
const slot: Slot = [7, at, at + 3600];
const a = {
  id: "z",
  systemid: 7,
  agbegin: new Date(at * 1000),
  agend: new Date((at + 3600) * 1000),
  agstatus: "Definitief",
  agtype: "Taxatie",
  aginactive: 0,
  employeeEmployeeid: 756270,
  hasRelation: 1,
  mauticContactId: null,
  candidate: 15,
  blocked: 0,
  projectId: null,
  agobjcode: "T212345",
  aglocation: "1234 AB Dorp Straat 1",
};

test("slechts één actuele, volledige meting", () => {
  for (const slots of [
    [],
    [slot, slot],
    [[7, at, at]],
    [[7, at, at + 1, "naam"]],
  ])
    assert.equal(parseFeed({ at, slots }, at), null);
  const next = parseFeed({ at, slots: [slot], notes: "privé" }, at)!;
  assert.deepEqual(next, { at, slots: [slot] });
  assert.equal(accepts(next, next), false);
  assert.equal(
    accepts({ ...next, at: at - 1, slots: [slot, [2, at, at + 60]] }, next),
    false,
  );
  assert.equal(parseFeed(next, at + 3600), null);
});
test("één actieve afspraak van Melvin met twee gecontroleerde sleutels", () => {
  assert.equal(compareSlot(slot, a, true).contact, 15);
  for (const patch of [
    { systemid: 3 },
    { agbegin: new Date(1) },
    { agend: null },
    { employeeEmployeeid: 2 },
    { aginactive: 1 },
    { agstatus: "Wacht op bevestiging" },
    { blocked: 1 },
    { mauticContactId: 16 },
    { candidate: null },
  ])
    assert.equal(compareSlot(slot, { ...a, ...patch }, true).contact, null);
  assert.equal(compareSlot(slot, a, false).contact, null);
});
const p = {
  id: "p",
  realworksId: null,
  createdAt: a.agbegin,
  woningAdres: "Straat 1 , 1234AB Dorp",
  woningPlaats: "Dorp",
  woningPostcode: "1234AB",
  type: "TAXATIE",
};
test("dubbele objectcode en dubbel adres blokkeren. Alleen adres blijft voorstel", () => {
  const one = { id: "1", realworksId: "SE1" };
  assert.equal(uniqueCodes([one, { ...one, id: "2" }]).get("SE1"), null);
  assert.equal(valuationMatch(a, [p, p], new Set(["p"])), null);
  assert.equal(valuationMatch(a, [p], new Set(["q"])), null);
  assert.equal(valuationMatch(a, [p], new Set())?.proven, false);
  assert.equal(valuationMatch(a, [p], new Set(["p"]))?.proven, true);
});
test("proefdraaien schrijft niets, een herhaling vult niets dubbel in", async () => {
  const row = { ...a };
  let writes = 0,
    logs = 0;
  const tx = {
    $queryRaw: async () => [row],
    project: { findMany: async () => [p] },
    taxatieMailArchive: {
      findMany: async () => [{ subject: "[T212345-456]", projectId: "p" }],
    },
    agendaAfspraak: {
      updateMany: async ({ data }: { data: unknown }) => {
        Object.assign(row, data);
        writes++;
        return { count: 1 };
      },
    },
    appSetting: { create: async () => logs++ },
  } as unknown as Parameters<typeof inspectCalendar>[0];
  const feed = { at, slots: [slot] };
  assert.equal((await inspectCalendar(tx, feed)).changes.length, 1);
  assert.equal(writes, 0);
  assert.equal((await inspectCalendar(tx, feed, true)).changes.length, 1);
  assert.equal((await inspectCalendar(tx, feed, true)).changes.length, 0);
  assert.deepEqual(
    [writes, logs, row.mauticContactId, row.projectId],
    [1, 1, 15, "p"],
  );
});
