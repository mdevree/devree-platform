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
      findMany: async () => [row],
      updateMany: async ({ data }: { data: unknown }) => {
        Object.assign(row, data);
        writes++;
        return { count: 1 };
      },
    },
    knowledgeSource: { findMany: async () => [] },
    appSetting: { findMany: async () => [], create: async () => logs++ },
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

import {
  reviewIdentity,
  reviewPrefix,
  valuationEvidence,
} from "./agendaValuation";
test("Rapport vraagt om dezelfde code, adres, lokale opnamedag en één opdracht", async () => {
  const past = {
    ...a,
    agbegin: new Date("2026-01-02T23:15Z"),
    agend: new Date("2026-01-03T00:15Z"),
  };
  const project = { ...p, createdAt: new Date("2026-01-01T10:00Z") };
  const report = {
    id: "r",
    realworksTaxcode: past.agobjcode,
    status: "ACTIVE",
    sourceType: "VALIDATED_REPORT",
    validationStatus: "NWWI_VALIDATED",
    reportAddress: p.woningAdres,
    reportPostcode: p.woningPostcode,
    reportCity: p.woningPlaats,
    metadata: { inspectionDate: "2026-01-03" },
    projectId: null,
  };
  const lookup = async (
    patch = {},
    others: unknown[] = [],
    projects = [project],
  ) => {
    const tx = {
      knowledgeSource: { findMany: async () => [{ ...report, ...patch }] },
      appSetting: { findMany: async () => [] },
      agendaAfspraak: { findMany: async () => others },
    } as unknown as Parameters<typeof valuationEvidence>[0];
    return (await valuationEvidence(tx, [past], projects)).get(past.systemid);
  };
  assert.equal(await lookup(), "report:r");
  for (const patch of [
    { metadata: null },
    { metadata: { inspectionDate: "2026-01-02" } },
    { projectId: "q" },
    { realworksTaxcode: "T222222" },
    { reportAddress: "Straat 1 A, 1234AB Dorp" },
    { reportAddress: "Straat 1, 5678CD Dorp" },
    { reportPostcode: "1234AC" },
    { status: "HIDDEN" },
    { validationStatus: null },
  ])
    assert.equal(await lookup(patch), undefined);
  assert.equal(
    await lookup({}, [{ ...past, systemid: 4, agobjcode: "T222222" }]),
    undefined,
  );
  assert.equal(
    await lookup({}, [{ ...past, systemid: 4, aglocation: "elders" }]),
    undefined,
  );
  assert.equal(
    await lookup({}, [], [project, { ...project, id: "q" }]),
    undefined,
  );
});

test("Controlebewijs mag een verwijderde of gewijzigde koppeling nooit herstellen", async () => {
  const visit = {
    ...a,
    projectId: p.id,
    agbegin: new Date("2026-02-05T12:00Z"),
    agend: new Date("2026-02-05T13:00Z"),
  };
  const project = { ...p, createdAt: visit.agbegin };
  const tx = {
    knowledgeSource: { findMany: async () => [] },
    agendaAfspraak: { findMany: async () => [visit] },
    appSetting: {
      findMany: async () => [
        {
          key: reviewPrefix + visit.systemid,
          value: { ...reviewIdentity(visit, p.id), source: "realworks-nwwi" },
        },
      ],
    },
  } as unknown as Parameters<typeof valuationEvidence>[0];
  assert.equal((await valuationEvidence(tx, [visit], [project])).size, 1);
  const mismatch = {
    ...tx,
    knowledgeSource: {
      findMany: async () => [
        { realworksTaxcode: visit.agobjcode, projectId: "another" },
      ],
    },
  } as unknown as typeof tx;
  const conflicts = new Set<number>();
  assert.equal(
    (await valuationEvidence(mismatch, [visit], [project], conflicts)).size,
    0,
  );
  assert.equal(conflicts.has(visit.systemid), true);
  for (const patch of [
    { projectId: null },
    { projectId: "q" },
    { agobjcode: "T222222" },
    { agend: new Date("2026-02-05T13:30Z") },
    { aglocation: "ander adres" },
    { id: "nieuwe-afspraak" },
  ])
    assert.equal(
      (await valuationEvidence(tx, [{ ...visit, ...patch }], [project])).size,
      0,
    );
});

test("Een Notion-rapport vereist een eigen registratie en het originele archief bij dit project", async () => {
  const visit = {
    ...a,
    agbegin: new Date("2026-09-05T12:00Z"),
    agend: new Date("2026-09-05T13:00Z"),
  };
  const project = { ...p, createdAt: visit.agbegin };
  const report = {
    id: "reg",
    realworksTaxcode: visit.agobjcode,
    projectId: p.id,
    reportAddress: p.woningAdres,
    reportPostcode: p.woningPostcode,
    reportCity: p.woningPlaats,
    sourceType: "REGISTERED_REPORT",
    status: "ACTIVE",
    validationStatus: "NWWI_REGISTERED",
    metadata: {
      inspectionDate: "2026-09-05",
      origin: "notion-nwwi-v1",
      archiveId: "mail",
    },
  };
  const check = async (archiveId: string, projectId: string, events = true) => {
    const tx = {
      knowledgeSource: { findMany: async () => [report] },
      knowledgeValidationEvent: {
        findMany: async () => (events ? [{ archiveId, sourceId: "reg" }] : []),
      },
      taxatieMailArchive: { findMany: async () => [{ id: "mail", projectId }] },
      agendaAfspraak: { findMany: async () => [visit] },
      appSetting: { findMany: async () => [] },
    } as unknown as Parameters<typeof valuationEvidence>[0];
    return (await valuationEvidence(tx, [visit], [project])).size;
  };
  assert.equal(await check("mail", p.id), 1);
  assert.equal(await check("mail", p.id, false), 0);
  assert.equal(await check("ander", p.id), 0);
  assert.equal(await check("mail", "ander"), 0);
});
