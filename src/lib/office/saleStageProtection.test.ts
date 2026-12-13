import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import type { Prisma, PrismaClient, ProjectStatus } from "@prisma/client";
import { protectedSale, proposalNeedsAttention } from "./draft";

const protectedStages: ProjectStatus[] = ["ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV", "VERKOCHT", "GEPASSEERD", "AFGEROND"];

test("verkoopfasen blijven onderscheiden van aankoop en wachten op klant", () => {
  for (const stage of protectedStages) assert.equal(protectedSale("VERKOOP", stage), true);
  assert.equal(protectedSale("AANKOOP", "KOOPAKTE"), false);
  assert.equal(protectedSale("VERKOOP", "MONDELING_AKKOORD"), false);
  assert.equal(protectedSale("VERKOOP", null), false);
  for (const stage of ["VERKOCHT_OV", "VERKOCHT"]) {
    for (const state of ["ERROR", "ACCEPTED"]) assert.equal(proposalNeedsAttention(state, stage, null, new Date()), false);
  }
});

test("vertraagde berichten controleren de actuele fase bij de schrijfactie", async (t) => {
  const globals = globalThis as typeof globalThis & { prisma?: PrismaClient };
  const old = globals.prisma;
  const env = process.env;
  process.env = { ...env, DOCUMENSO_WEBHOOK_SECRET: "test", N8N_WEBHOOK_SECRET: "test", AI_INFO_EMAIL_WEBHOOK_URL: "" };
  t.after(() => { globals.prisma = old; process.env = env; });
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ success: true, concept: { documentId: 7 } }));
  const project = { id: "p", type: "VERKOOP", projectStatus: "OFFERTE_VERSTUURD", contacts: [] };
  const proposal = { id: "v", status: "OPEN", projectId: project.id, project };
  const writes: Prisma.ProjectUpdateManyArgs[] = [];
  let accepted = false;
  let claims = 0;
  let costUpdates = 0;
  let lockedStage = project.projectStatus;
  const db = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      assert.match(sql.join("?"), /FOR UPDATE/);
      return [{ type: project.type, projectStatus: lockedStage, cancelledAt: null }];
    },
    project: {
      findUnique: async () => project,
      findUniqueOrThrow: async () => ({ ...project, projectStatus: "VERKOCHT" }),
      update: async ({ data }: Prisma.ProjectUpdateArgs) => {
        costUpdates++;
        assert.equal(data.projectStatus, undefined);
      },
      updateMany: async (args: Prisma.ProjectUpdateManyArgs) => {
        writes.push(args);
        return { count: 0 }; // Verkoopfase veranderde na de initiële lezing.
      },
    },
    projectProposal: {
      findUnique: async () => proposal,
      updateMany: async ({ data }: Prisma.ProjectProposalUpdateManyArgs) => {
        if (data.status === "ACCEPTING") claims++;
        return { count: 1 };
      },
      update: async ({ data }: Prisma.ProjectProposalUpdateArgs) => { accepted = data.status === "ACCEPTED"; },
    },
    officeReview: { findUnique: async () => null },
    $transaction: async (arg: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) =>
      Array.isArray(arg) ? Promise.all(arg) : arg(db),
  };
  globals.prisma = db as unknown as PrismaClient;
  const { POST: doc } = await import("../../app/api/webhooks/documenso/route");
  const { POST: remark } = await import("../../app/api/public/otd/proposal/[token]/remarks/route");
  const { POST: accept } = await import("../../app/api/public/otd/proposal/[token]/accept/route");
  const { POST: sync } = await import("../../app/api/projecten/webhook/route");
  const { POST: propose } = await import("../../app/api/projecten/[id]/otd/proposal/route");
  const { POST: createLink } = await import("../../app/api/projecten/[id]/otd/proposal-link/route");
  const req = (body: object) => new NextRequest("https://example.invalid/", {
    method: "POST", headers: { "x-webhook-secret": "test" }, body: JSON.stringify(body),
  });
  const result = await doc(req({ event: "DOCUMENT_COMPLETED", externalId: "devree-platform-project-p" }));
  assert.equal((await result.json()).projectStatus, "VERKOCHT");
  const params = Promise.resolve({ token: "test" });
  for (const stage of ["VERKOCHT", "VERKOCHT_OV", "ONDER_BOD", "GEPASSEERD", "AFGEROND"]) {
    lockedStage = stage;
    assert.equal((await accept(req({}), { params })).status, 409);
  }
  assert.equal(claims, 0);
  assert.equal(costUpdates, 0);
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(accepted, false);
  lockedStage = "MONDELING_AKKOORD";
  assert.equal((await remark(req({}), { params })).status, 200);
  assert.equal((await accept(req({}), { params })).status, 200);
  assert.equal(claims, 1);
  assert.equal(costUpdates, 1);
  assert.ok(accepted, "bewaar het akkoord ook als de projectfase al verder is");
  assert.deepEqual(writes.map((w) => w.data.projectStatus), ["OTD_ONDERTEKEND", "OFFERTE_VERSTUURD", "OTD_VERSTUURD"]);
  for (const { where } of writes) {
    assert.equal(where?.id, "p");
    assert.equal(where?.cancelledAt, null);
    const filters = Array.isArray(where?.AND) ? where.AND : [where];
    const exclusions = filters[0]?.OR?.flatMap((f) =>
      f.projectStatus && typeof f.projectStatus === "object" ? f.projectStatus.notIn ?? [] : []
    );
    for (const stage of protectedStages) assert.ok(exclusions?.includes(stage), stage);
  }
  assert.ok(JSON.stringify(writes[1].where).includes("MONDELING_AKKOORD"));
  assert.ok(!JSON.stringify(writes[2].where).includes("MONDELING_AKKOORD"));
  for (const stage of [...protectedStages, "MONDELING_AKKOORD"]) {
    project.projectStatus = stage;
    const response = await sync(req({ notionPageId: "n", projectStatus: "LEAD" }));
    assert.equal((await response.json()).project.projectStatus, stage);
    if (stage !== "MONDELING_AKKOORD") {
      const options = { params: Promise.resolve({ id: project.id }) };
      assert.equal((await propose(req({}), options)).status, 409);
      assert.equal((await createLink(req({}), options)).status, 409);
    }
  }
  for (const stage of ["ONDER_BOD", "VERKOCHT_OV", "VERKOCHT"]) {
    assert.equal((await sync(req({ name: "test", projectStatus: stage }))).status, 409);
  }
  project.type = "AANKOOP";
  project.projectStatus = lockedStage = "KOOPAKTE";
  assert.equal((await accept(req({}), { params })).status, 200);
  assert.equal(claims, 2);
  assert.equal(costUpdates, 1);
});
