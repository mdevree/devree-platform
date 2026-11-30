import test from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";

const address = "Voorbeeldstraat 1";
const source = {
  code: "123",
  relationId: "456",
  html: "<b>Bezichtiging (planner): Voorbeeldstraat 1</b><br>Voorbeeldstraat 1<br>Definitief<br>Locatie: Voorbeeldstraat 1<br>Mevrouw Anna Test<br>Mobiel: +31600000001<br>Email: 'anna@example.invalid'<br>",
};

test("agenda → Mautic → herlezing → afspraak, inclusief uitval na aanmaak en herhaling", async (t) => {
  const appointment = {
    systemid: 10,
    agtype: "Bezichtiging (planner)",
    agdescr: address,
    agstatus: "Definitief",
    agrcode: "123",
    relationRelationid: "456",
    mauticContactId: null as number | null,
    aginactive: false,
    enrichmentStatus: null as string | null,
  };
  const db = {
    appSetting: { upsert: async () => ({}) },
    $queryRaw: async () => [],
    agendaAfspraak: {
      findUnique: async () => ({ ...appointment }),
      findMany: async () => [appointment],
      updateMany: async ({ data }: { data: Partial<typeof appointment> }) => {
        Object.assign(appointment, data);
        return { count: 1 };
      },
    },
  };
  const globals = globalThis as typeof globalThis & { prisma?: PrismaClient };
  const original = globals.prisma;
  globals.prisma = {
    $transaction: (run: (tx: typeof db) => Promise<unknown>) => run(db),
  } as unknown as PrismaClient;
  t.after(() => {
    globals.prisma = original;
  });
  const { reconcileViewingContact } = await import("./viewingContactImport");

  type Customer = { id: number; fields: { all: Record<string, string> } };
  let contact: Customer | null = null,
    creates = 0,
    failRead = true;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/oauth/v2/token") return Response.json({ access_token: "fixture", expires_in: 300 });
    if (pathname === "/api/contacts") {
      const field = searchParams.get("where[0][col]")!,
        value = searchParams.get("where[0][val]");
      const match = contact && contact.fields.all[field] === value ? contact : null;
      return Response.json({ total: match ? 1 : 0, contacts: match ? { [match.id]: match } : {} });
    }
    if (pathname === "/api/contacts/new") {
      creates++;
      contact = { id: 55, fields: { all: JSON.parse(String(init.body)) } };
    } else if (pathname === "/api/contacts/55/edit") {
      Object.assign(contact!.fields.all, JSON.parse(String(init.body)));
    } else if (pathname === "/api/contacts/55" && failRead) {
      failRead = false;
      return new Response("", { status: 503 });
    } else assert.equal(pathname, "/api/contacts/55");
    return Response.json({ contact });
  });

  assert.equal((await reconcileViewingContact(10, { ...source, relationId: "999" })).status, "changed");
  assert.equal((await reconcileViewingContact(10, { ...source, html: "" })).status, "awaiting_details");
  assert.equal((await reconcileViewingContact(10, source, true)).status, "would_create");
  assert.equal(creates, 0);
  await assert.rejects(reconcileViewingContact(10, source), /503/);
  assert.equal(appointment.mauticContactId, null);
  assert.equal(creates, 1);
  assert.equal((await reconcileViewingContact(10, source)).status, "linked");
  assert.equal(appointment.mauticContactId, 55);
  assert.equal((await reconcileViewingContact(10, source)).status, "linked");
  assert.equal(creates, 1);

  // Another person with the same address in Mautic must not acquire this Realworks identity.
  appointment.mauticContactId = null;
  contact = {
    id: 55,
    fields: { all: { firstname: "Ander", lastname: "Persoon", email: "anna@example.invalid" } },
  };
  assert.equal((await reconcileViewingContact(10, source)).status, "review");
  assert.equal(appointment.mauticContactId, null);
  assert.equal(appointment.enrichmentStatus, "needs_review");
  assert.equal(contact.fields.all.realworks_code, undefined);
  assert.equal(creates, 1);

  // A tracked browser can have a Realworks code from more than one visitor.
  contact.fields.all = { realworks_code: "123" };
  assert.deepEqual(await reconcileViewingContact(10, source), {
    status: "review", reason: "anonymous_tracking_contact",
  });
  assert.equal(appointment.mauticContactId, null);
  assert.deepEqual(contact.fields.all, { realworks_code: "123" });

  contact.fields.all = { email: "anna@example.invalid" };
  assert.deepEqual(await reconcileViewingContact(10, source), {
    status: "review",
    reason: "email_identity_unverified",
  });
  contact.fields.all = { email: "anna@example.invalid", firstname: "Anna", lastname: "Test" };
  assert.equal((await reconcileViewingContact(10, source)).status, "linked");
  assert.equal(appointment.mauticContactId, 55);
  assert.equal(creates, 1);
});
