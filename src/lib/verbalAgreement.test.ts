import test from "node:test";
import assert from "node:assert/strict";
import { checkVerbalStage, saveProjectFields, StageConflict, WAITING } from "./verbalAgreement";
import { prisma } from "./prisma";
import { readExpectedSales } from "./expectedSales";
import { readProposalWatch } from "./proposalWatch";

const updatedAt = new Date("2026-12-02T00:00:00Z");
const before = { type: "VERKOOP", projectStatus: "OFFERTE_VERSTUURD", updatedAt, verbalAgreementAt: null, cancelledAt: null } as const;
const enter = { projectStatus: WAITING } as const;
const version = updatedAt.toISOString();

test("wachtstatus vereist een actuele, open verkoop vóór ondertekening", () => {
  for (const row of [{ type: "AANKOOP" }, { cancelledAt: updatedAt }, { projectStatus: "OTD_ONDERTEKEND" }] as const)
    assert.throws(() => checkVerbalStage({ ...before, ...row }, enter, version), StageConflict);
  for (const stale of [undefined, null, "2024-01-01", 0])
    assert.throws(() => checkVerbalStage(before, enter, stale), StageConflict);
  assert.throws(() => checkVerbalStage({ ...before, projectStatus: "OTD_VERSTUURD" },
    { projectStatus: "LEAD" }, "2024-01-01"), StageConflict);
  const now = new Date();
  const waiting = { ...before, ...enter, verbalAgreementAt: now } as const;
  assert.deepEqual(checkVerbalStage(before, enter, version, now), { verbalAgreementAt: now });
  assert.equal(checkVerbalStage(waiting, {}, undefined), null);
  assert.equal(checkVerbalStage(waiting, enter, version), null);
  assert.deepEqual(checkVerbalStage(waiting, { projectStatus: "LEAD" }, version), { verbalAgreementAt: null });
});

test("geïsoleerde MySQL-proef met een verlopen voorstel, audit en terugzetten",
  { skip: process.env.VERBAL_DB_TEST !== "1" }, async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.pathname, "/verbaal_test_c0de12");
    const rollback = new Error("test rollback");
    try {
      await prisma.$transaction(async tx => {
        const p = await tx.project.create({ data: { name: "Test", type: "VERKOOP", projectStatus: before.projectStatus,
          woningAdres: "Voorbeeldstraat 3", proposals: { create: { tokenHash: "fixture", expiresAt: updatedAt } } } });
        const version = p.updatedAt.toISOString();
        await assert.rejects(saveProjectFields(tx, p.id, enter, version, "webhook"), StageConflict);
        const result = await saveProjectFields(tx, p.id, enter, version, "test");
        assert.ok(result.verbalAgreementAt);
        assert.equal(result.projectStatus, WAITING);
        const changed = await saveProjectFields(tx, p.id, { status: "lead" }, undefined, "test");
        assert.deepEqual(changed.verbalAgreementAt, result.verbalAgreementAt);
        const now = new Date();
        assert.equal((await readExpectedSales(tx, now)).items[0]?.projectId, p.id);
        assert.equal((await readProposalWatch(tx, now)).items.length, 0);
        const restored = await saveProjectFields(tx, p.id, { projectStatus: before.projectStatus }, changed.updatedAt.toISOString(), "test");
        assert.equal(restored.verbalAgreementAt, null);
        assert.equal((await readProposalWatch(tx, now)).items[0]?.projectId, p.id);
        assert.equal(await tx.officeChange.count({ where: { domain: "project", recordId: p.id } }), 2);
        const proposal = await tx.projectProposal.update({ where: { tokenHash: "fixture" }, data: { status: "ACCEPTED" } });
        assert.deepEqual(proposal.expiresAt, updatedAt);
        await assert.rejects(saveProjectFields(tx, p.id, enter, restored.updatedAt.toISOString(), "test"), StageConflict);
        throw rollback;
      });
    } catch (e) {
      if (e !== rollback) throw e;
    } finally { await prisma.$disconnect(); }
  });
