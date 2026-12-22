import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

const load = createRequire(__filename);
function stub(path: string, value: unknown) {
  const resolved = load.resolve(path);
  load.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: value } as NodeJS.Module;
}

test("gespreks-API gebruikt actuele namen vóór paginering en haalt paginanamen samen op", async () => {
  const calls = [
    { mauticContactId: 7, contactName: null },
    { mauticContactId: 7, contactName: "Oude naam" },
    { mauticContactId: 9, contactName: "Gewiste naam" },
    { mauticContactId: 11, contactName: "Verwijderde kaart" },
    { mauticContactId: null, contactName: "Kantoorhistorie" },
  ];
  let available = true;
  let currentName = "Nieuwe naam";
  const queries: Prisma.Sql[] = [];
  let listArgs: Prisma.CallFindManyArgs | undefined;
  let countArgs: Prisma.CallCountArgs | undefined;
  let actor = "ander";
  let active = true;
  process.env.WEBPHONE_USER_ID = "eigenaar";
  stub("./auth", { auth: async () => ({user:{id:actor}}) });
  stub("./prisma", { prisma: {
    $queryRaw: async (sql: Prisma.Sql) => {
      queries.push(sql);
      if (!available) throw Error("View offline");
      if (sql.text.includes("LOCATE(")) return [{ id: BigInt(7) }];
      return [{ id: BigInt(7), name: currentName }, { id: BigInt(9), name: null }];
    },
    pbxEvent: {findMany:async()=>[]},
    user: {findUnique:async()=>({active})},
    call: {
      findMany: async (args: Prisma.CallFindManyArgs) => { listArgs = args; return calls; },
      count: async (args: Prisma.CallCountArgs) => { countArgs = args; return calls.length; },
    },
  } });
  const { GET } = load("../app/api/calls/route");
  async function get(query = "") {
    queries.length = 0;
    const res = await GET(new NextRequest("https://example.test/api/calls?" + query));
    assert.equal(res.status, 200);
    return (await res.json()).calls;
  }
  assert.deepEqual(await get(), [
    { mauticContactId: 7, contactName: "Nieuwe naam", contactMissing: false },
    { mauticContactId: 7, contactName: "Nieuwe naam", contactMissing: false },
    { mauticContactId: 9, contactName: null, contactMissing: false },
    { mauticContactId: 11, contactName: null, contactMissing: true },
    { mauticContactId: null, contactName: "Kantoorhistorie", contactMissing: false },
  ]);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, [7, 9, 11]);

  currentName = "Verbeterde naam";
  assert.equal((await get("search=Verbeterde&page=2&limit=1"))[0].contactName, currentName);
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[0].values, ["Verbeterde"]);
  assert.deepEqual(listArgs?.where, countArgs?.where);
  assert.equal(listArgs?.skip, 1);
  const filters = JSON.stringify(listArgs?.where);
  assert.ok(filters.includes('"mauticContactId":{"in":[7]}'));
  assert.ok(filters.includes('"mauticContactId":null,"contactName":{"contains":"Verbeterde"}'));

  assert.match(filters,/pbxspraak-/);
  assert.doesNotMatch(filters,/pbx-owner-/);
  actor = "eigenaar";
  await get();
  assert.match(JSON.stringify(listArgs?.where),/pbx-owner-[a-f0-9]{64}/);
  active = false;
  await get();
  assert.doesNotMatch(JSON.stringify(listArgs?.where),/pbx-owner-/);
  available = false;
  const fallback = await get("search=Oude");
  assert.equal(fallback[1].contactName, "Oude naam");
  assert.equal(fallback[3].contactMissing, false);
  assert.ok(JSON.stringify(listArgs?.where).includes('"contactName":{"contains":"Oude"}'));
});
