import test from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";

test("mailkaart wordt exact gezocht en na gelijktijdige aanmaak en verloren bevestiging teruggevonden", async t => {
  const globals = globalThis as typeof globalThis & {prisma?: PrismaClient};
  const original = globals.prisma;
  let previous: Promise<unknown> = Promise.resolve();
  const tx = { $queryRaw: async () => [{id:"lock"}],appSetting:{deleteMany:async()=>({count:1})} };
  globals.prisma = { appSetting:{findUnique:async()=>({id:"lock"}),createMany:async()=>({count:1})}, $executeRaw: async () => 1, $transaction: (work: (db: typeof tx) => Promise<unknown>) => {
    const next = previous.then(() => work(tx));
    previous = next.catch(() => {});
    return next;
  } } as unknown as PrismaClient;
  const locks=globalThis as typeof globalThis & {contactReservations?:PrismaClient};
  locks.contactReservations=globals.prisma;
  t.after(()=>{delete locks.contactReservations;});
  t.after(() => { globals.prisma = original; });
  const { resolveMailContact } = await import("./mailContact");
  const email = "office@example.invalid";
  const card = { id: 126, fields: { all: { email } } };
  let created = 0, total = 0, failReadback = true;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.pathname === "/oauth/v2/token") return Response.json({ access_token: "fixture", expires_in: 300 });
    if (url.pathname === "/api/contacts/new") {
      created++; total=1;
      return Response.json({contact:card});
    }
    assert.equal(url.searchParams.get("where[0][val]"),email);
    assert.equal(url.searchParams.get("where[0][expr]"),"eq");
    if (total && failReadback) { failReadback = false; return new Response(null,{status:503}); }
    const contacts = total === 0 ? [] : total === 1 ? [card] : [card,{...card,id:127}];
    return Response.json({total,contacts});
  });
  assert.deepEqual((await resolveMailContact(email,false)).body,{});
  const first = await Promise.allSettled([resolveMailContact(email,true),resolveMailContact(email,true)]);
  assert.equal(first[0].status,"rejected"); assert.equal(first[1].status,"fulfilled");
  assert.equal((await resolveMailContact(email,true)).body.id,126);
  assert.equal(created,1);
  total=2;
  assert.equal((await resolveMailContact(email,true)).status,409);
  assert.equal(created,1);
});
