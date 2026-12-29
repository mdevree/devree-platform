import test from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import {
  checkProjects,
  guardCreation,
  guardProjectEdit,
  DuplicateProject,
  objectCode,
  InvalidCode,
} from "./projectDuplicates";
import { saveProjectFields, StageConflict } from "./verbalAgreement";

const lead = {
  id: "lead",
  status: "lead",
  name: "Mr J R Voorbeeldstraat 33, DORP",
  type: "VERKOOP",
  projectStatus: "LEAD",
  realworksId: "SE12345",
  cancelledAt: null,
  updatedAt: new Date("2026-12-01T10:00:00Z"),
  address: null,
  woningAdres: "Mr J R Voorbeeldstraat 33",
  woningPostcode: "1234AB",
  woningPlaats: "Dorp",
} as const;
const tx = {
  project: { findMany: async () => [lead] },
} as unknown as Prisma.TransactionClient;
const newSale = {
  name: "Verkoop Mr. J.R. Voorbeeldstraat 33",
  type: "VERKOOP",
} as const;

test("lead wordt ondanks andere schrijfwijze gevonden, toevoegingen blijven apart", () => {
  const result = checkProjects(newSale, [lead]);
  assert.equal(result.matches[0]?.lead, true);
  assert.equal(result.matches[0]?.reason, "adres");
  assert.ok(result.separate);
  for (const name of [
    "Mr J R Voorbeeldstraat 33A",
    "Mr J R Voorbeeldstraat 33-B",
    "Mr J R Voorbeeldstraat 3",
    "Mr J R Voorbeeldstraat 331",
    "Mr J R Voorbeeldstraat 33 bis",
  ]) {
    assert.equal(checkProjects({ name }, [lead]).matches.length, 0);
  }
  assert.equal(
    checkProjects({ name: "Ander", woningAdres: lead.woningAdres }, [lead])
      .matches.length,
    1,
  );
  assert.equal(
    checkProjects({ ...newSale, type: "TAXATIE" }, [lead]).matches.length,
    0,
  );
  assert.equal(
    checkProjects({ name: lead.name }, [{ ...lead, cancelledAt: new Date() }])
      .matches[0].lead,
    false,
  );
  assert.equal(
    checkProjects({ name: lead.name }, [{ ...lead, projectStatus: "ACTIEF" }])
      .matches[0].lead,
    false,
  );
});

test("een aparte opdracht vereist een actuele bevestiging en staat nooit een gelijke code toe", async () => {
  const { separate } = checkProjects(newSale, [lead]);
  await assert.rejects(guardCreation(tx, newSale, null), DuplicateProject);
  await guardCreation(tx, newSale, separate);
  await assert.rejects(
    guardCreation(tx, { ...newSale, woningPostcode: "1234XZ" }, separate),
    DuplicateProject,
  );
  assert.notEqual(
    checkProjects(newSale, [{ ...lead, updatedAt: new Date() }]).separate,
    separate,
  );
  assert.equal(objectCode(" se-12345 "), "SE12345");
  assert.throws(() => objectCode({ set: "SE12345" }), InvalidCode);
  for (const code of ["SE12345", " se12345 ", "SE 12345"]) {
    await assert.rejects(
      guardCreation(tx, { ...newSale, realworksId: code }, separate),
      DuplicateProject,
    );
    await assert.rejects(
      guardProjectEdit(
        tx,
        { ...lead, id: "other", realworksId: null },
        { realworksId: code },
      ),
      DuplicateProject,
    );
    await guardProjectEdit(tx, lead, { realworksId: code });
  }
  await assert.rejects(
    guardCreation(tx, { type: "TAXATIE", realworksId: "SE12345" }, null),
    DuplicateProject,
  );
});

test("activeren wijzigt alleen de fase van de actuele lead en legt dit vast", async () => {
  let writes = 0,
    logs = 0;
  const db = {
    $queryRaw: async () => [],
    officeChange: {
      create: async () => {
        logs++;
      },
    },
    project: {
      findUniqueOrThrow: async () => lead,
      findMany: async () => [lead],
      update: async (args: { data: object }) => {
        writes++;
        assert.deepEqual(args.data, {
          projectStatus: "ACTIEF",
          status: "actief",
        });
        return { ...lead, ...args.data };
      },
    },
  } as unknown as Prisma.TransactionClient;
  await assert.rejects(
    saveProjectFields(
      db,
      lead.id,
      { projectStatus: "ACTIEF" },
      "2026-01-01",
      "test",
    ),
    StageConflict,
  );
  const updated = await saveProjectFields(
    db,
    lead.id,
    { projectStatus: "ACTIEF" },
    lead.updatedAt.toISOString(),
    "test",
  );
  assert.equal(updated.id, lead.id);
  assert.equal(writes, 1);
  assert.equal(logs, 1);
});

test("andere plaats of postcode voorkomt activeren. Ook oude leads zijn vindbaar", async () => {
  for (const location of [
    { woningPlaats: "Stad" },
    { woningPostcode: "1234ZZ" },
  ]) {
    assert.equal(
      checkProjects({ ...newSale, ...location }, [lead]).matches[0].lead,
      false,
    );
  }
  assert.equal(
    checkProjects({ name: "Mr J R Voorbeeldstraat 33 te Dorp" }, [
      { ...lead, projectStatus: null },
    ]).matches[0].lead,
    true,
  );
  assert.equal(
    checkProjects({ name: "Testlaan 33-A1" }, [
      { ...lead, woningAdres: "Testlaan 33 A1" },
    ]).matches.length,
    1,
  );
  await assert.rejects(
    guardProjectEdit(tx, { ...lead, id: "other" }, { projectStatus: "ACTIEF" }),
    DuplicateProject,
  );
});
