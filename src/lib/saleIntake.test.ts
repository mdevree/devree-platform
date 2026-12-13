import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import type { Prisma, PrismaClient } from "@prisma/client";
import { normalizeRealworksBrokerObjectForOtd, realworksPropertyImport } from "./otd";
import { assessSaleIntake } from "./saleIntake";

const now = new Date("2026-12-13T10:00:00Z");
const sale = {
  _systemid: "12345", objectcode: "SE12345", lisnr: "SE12345", project_systemid: "34567",
  lisstreet: "Voorbeeldstraat", liststrnr: "9", house_letter: "A", liszipcode: "1234 AB", liscity: "Teststad",
  lisstate: "6", lisstate_label: "Verkocht", lissttrans: "12-12-2026",
};
const project = {
  realworksSystemId: "12345", realworksId: "SE12345", realworksProjectSystemId: "34567",
  woningAdres: "Voorbeeldstraat 9A", woningPostcode: "1234AB", woningPlaats: "TESTSTAD",
  projectStatus: "ACTIEF", status: "actief", cancelledAt: null,
};
type Candidate = Parameters<typeof assessSaleIntake>[0][number];
function assess(changes: Record<string, unknown> = {}, rows: Candidate[] = [project]) {
  const fields = { ...sale, ...changes };
  const otd = normalizeRealworksBrokerObjectForOtd(fields, now);
  return assessSaleIntake(rows, otd, fields, realworksPropertyImport(otd, fields.lissttrans, now));
}

test("bestaande transportregel geldt alleen na de transportdag voor definitieve verkoop", () => {
  assert.equal(assess().completed, true);
  assert.ok(assess({}, []).ignoredReason);
  assert.equal(assess({}, [{ ...project, projectStatus: "VERKOCHT" }]).completed, true);
  assert.equal(assess({ objectcode: undefined, lisnr: undefined }).completed, true);
  assert.equal(assess({ lisstate_label: undefined }).completed, true);
  for (const lissttrans of [null, "31-02-2020", "13-12-2026", "14-12-2026"]) {
    assert.equal(assess({ lissttrans }).completed, false);
  }
  for (const changes of [
    { lisstate: "4" }, { lisstate_label: "Verkocht o.v." },
    { lisstate__MASK: "6;Verkocht onder voorbehoud" }, { lisstate_label: "Verhuurd" },
    { lissalecon_label: "per maand" }, { lisstate: "1" },
  ]) {
    assert.ok(assess(changes).ignoredReason);
    assert.ok(assess(changes, []).ignoredReason);
  }
});

test("dossierfasen en annuleringen blijven beschermd, ook bij een verlopen transportdatum", () => {
  for (const projectStatus of ["GEANNULEERD", "AFGEROND", "MONDELING_AKKOORD", "GEPASSEERD", "ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV"]) {
    assert.equal(assess({}, [{ ...project, projectStatus }]).completed, false);
    assert.equal(assess({}, [{ ...project, status: projectStatus.toLowerCase() }]).completed, false);
  }
  assert.equal(assess({}, [{ ...project, cancelledAt: now }]).completed, false);
});

test("dubbele, tegenstrijdige en gedeeltelijk verkeerde sleutels leiden nooit tot herlinken", () => {
  assert.ok(assess({}, [project, project]).ignoredReason);
  for (const changes of [
    { lisnr: "SE33333" }, { project_systemid: "777" }, { _systemid: "999" },
    { objectcode: "SE77777", lisnr: "SE77777" }, { house_letter: "B" },
    { liszipcode: "1234 CD" }, { liscity: "Elders" },
  ]) {
    assert.ok(assess(changes).ignoredReason);
    assert.ok(assess({ ...changes, lisstate: "1", lisstate_label: "Beschikbaar" }).ignoredReason);
  }
  const addressOnly = [{ ...project, realworksId: null, realworksSystemId: null }];
  assert.ok(assess({}, addressOnly).ignoredReason);
  assert.ok(assess({ lisstate: "4", lisstate_label: "Verkocht onder voorbehoud" }, addressOnly).ignoredReason);
  assert.deepEqual(assess({ lisstate: "13", lisstate_label: "In aanmelding" }, addressOnly), { completed: false });
});

test("intakeroute schrijft alleen na eenduidige selectie en bewaart de publieke code bij een gedeeltelijke save", async (t) => {
  const scope = globalThis as typeof globalThis & { prisma?: PrismaClient };
  const old = scope.prisma;
  const env = process.env;
  process.env = { ...env, N8N_WEBHOOK_SECRET: "test-intake" };
  t.after(() => { scope.prisma = old; process.env = env; });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("geen netwerk"); });
  const updates: Prisma.ProjectUpdateArgs["data"][] = [];
  let rows = [project, project];
  let pending = false;
  let corrected = false;
  let audited = 0;
  const tx = {
    projectProposal: {
      findFirst: async ({ where }: Prisma.ProjectProposalFindFirstArgs) => {
        assert.match(JSON.stringify(where), /ACCEPTING/);
        assert.match(JSON.stringify(where), /OPEN/);
        assert.match(JSON.stringify(where), /expiresAt/);
        return pending ? { id: "proposal" } : null;
      },
    },
    officeChange: {
      findFirst: async ({ where }: Prisma.OfficeChangeFindFirstArgs) => {
        assert.match(JSON.stringify(where), /2019-12-31T23:00:00.000Z/);
        return corrected ? { id: 1 } : null;
      },
      create: async () => { audited++; },
    },
    project: {
      findMany: async ({ take }: Prisma.ProjectFindManyArgs) => {
        assert.equal(take, 2);
        return rows.map((row) => ({ ...row, id: "p", updatedAt: now }));
      },
      update: async ({ data }: Prisma.ProjectUpdateArgs) => {
        updates.push(data);
        return { ...project, ...data, id: "p" };
      },
    },
  };
  scope.prisma = {
    $transaction: (fn: (client: typeof tx) => unknown, props: { isolationLevel: string }) => {
      assert.equal(props.isolationLevel, "Serializable");
      return Promise.resolve(fn(tx));
    },
  } as unknown as PrismaClient;
  const { POST } = await import("../app/api/otd/intake/realworks/route");
  const send = async (patch: Record<string, unknown>) => {
    const response = await POST(new NextRequest("https://example.invalid/", {
      method: "POST", headers: { "x-webhook-secret": "test-intake" },
      body: JSON.stringify({ data: { ...sale, lissttrans: "01-01-2020", ...patch } }),
    }));
    return response.json();
  };
  assert.equal((await send({})).ignored, true);
  assert.equal(updates.length, 0);
  for (const projectStatus of ["GEANNULEERD", "AFGEROND", "MONDELING_AKKOORD"]) {
    rows = [{ ...project, projectStatus }];
    assert.equal((await send({ lisrcode: "42", courtage3: "1,50", lissalepr: "100.000,00" })).ignored, true);
    assert.equal((await send({ lisstate: "13", lisstate_label: "In aanmelding" })).ignored, true);
  }
  assert.equal(updates.length, 0);
  rows = [project];
  await send({ courtage3: "1,50", lissalepr: "100.000,00", lisstate: "1", lisstate_label: "Beschikbaar", objectcode: undefined, lisnr: undefined });
  assert.equal(updates[0].projectStatus, undefined);
  assert.equal(updates[0].courtagePercentage, 1.5);
  assert.equal(updates[0].vraagprijs, 100000);
  assert.equal(updates[0].realworksId, undefined);
  await send({});
  assert.equal(updates[1].projectStatus, "AFGEROND");
  rows = [{ ...project, projectStatus: "VERKOCHT_OV" }];
  await send({});
  assert.equal(updates[2].projectStatus, undefined);
  assert.equal(updates[2].status, undefined);
  rows = [project];
  pending = true;
  await send({});
  assert.equal(updates[3].projectStatus, undefined);
  pending = false;
  corrected = true;
  await send({});
  assert.equal(updates[4].projectStatus, undefined);
  assert.equal(audited, 1);
  rows = [];
  assert.equal((await send({})).ignored, true);
});
