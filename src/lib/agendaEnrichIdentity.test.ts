import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";

test("agenda stopt vóór schrijven bij een anonieme webcode of een andere eigenaar van de e-mail", async (t) => {
  const appointment = { id: "appointment", systemid: 10, agtype: "Bellen", agrcode: "123", relationRelationid: "456" };
  const globals = globalThis as typeof globalThis & { prisma?: PrismaClient };
  const previous = globals.prisma;
  let hasCapture = false;
  let proof = false, locks = 0, proofContact = 41;
  globals.prisma = {
    appSetting: { findUnique: async ({where}:{where:{key:string}}) =>
        where.key==="agenda_contact_import_lock" || proof ? {id:"lock"} : null },
    $transaction: async (run: (tx:unknown)=>Promise<unknown>)=>run(globals.prisma),
    $queryRaw: async (sql:TemplateStringsArray)=>{
      if (sql[0].includes("dv_agenda_checked")) return [{contact_id:proofContact}];
      assert.match(sql.join(""),/FOR UPDATE/);
      locks++;
      return [{id:"lock"}];
    },
    agendaAfspraak: { findUnique: async () => appointment },
    realworksBackupCapture: { findMany: async () => hasCapture ? [{
      requestBodyPreview: JSON.stringify({ _systemid: "456", rcode: "123", firstname: "Ada", lastname: "Bron", email: "ada@example.invalid" }),
    }] : [] },
  } as unknown as PrismaClient;
  t.after(() => { globals.prisma = previous; });
  let primary: Record<string, string> = { realworks_code: "123" };
  const writes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/oauth/v2/token") return Response.json({ access_token: "fixture", expires_in: 300 });
    if (init?.method && init.method !== "GET") writes.push(pathname);
    const card = { id: 41, fields: { all: primary } };
    if (pathname === "/api/contacts/41") return Response.json({ contact: card });
    assert.equal(pathname, "/api/contacts");
    const field = searchParams.get("where[0][col]");
    const matches = field === "realworks_code" ? [card] : field === "email" ? [
      { id: 42, fields: { all: { email: "ada@example.invalid", firstname: "Ada", lastname: "Bron" } } },
    ] : [];
    return Response.json({ total: matches.length, contacts: Object.fromEntries(matches.map(c => [c.id, c])) });
  });
  const { enrichAgendaAfspraak } = await import("./agendaEnrich");
  await assert.rejects(enrichAgendaAfspraak("appointment"), /anonieme bezoekerskaart/);
  hasCapture = true;
  primary = { realworks_code: "123", firstname: "Ander", lastname: "Contact" };
  await assert.rejects(enrichAgendaAfspraak("appointment"), /verschillende Mautic-kaarten/);
  assert.equal(locks,2);
  proof=true;
  Object.assign(appointment,{mauticContactId:41});
  const before=globalThis.fetch;
  t.mock.method(globalThis,"fetch",async()=>{throw Error("Geen contactverrijking bij afspraakbewijs")});
  assert.equal((await enrichAgendaAfspraak("appointment"))?.mauticContactId,41);
  proofContact=42;
  assert.equal(await enrichAgendaAfspraak("appointment"),null);
  assert.equal(locks,2);
  globalThis.fetch=before;
  assert.deepEqual(writes, []);
});
