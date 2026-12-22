import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { NextRequest } from "next/server";
import { digest } from "./spraak";
import { pairPrefix } from "./spraakPair";

const load = createRequire(__filename);
const owner = "fixture-owner";
const staff = "fixture-staff";
const ownerKey = "pbx-owner-" + digest(owner);
const timestamp = new Date("2026-12-20T08:00:00Z");
const pbxId = "pbxspraak-" + "a".repeat(32);
const voysId = "voys-test-1";
const pbx = { id: pbxId, callId: pbxId, direction: "outbound", callerNumber: "201",
  destinationNumber: "0612345678", status: "ended", reason: "pbx-201",
  timestamp, updatedAt: timestamp, destinationUser: ownerKey, contactName: "PBX 201 · eigen centrale",
  _count: { notes: 2 } };
const voys = { ...pbx, id: voysId, callId: "external", callerNumber: "+31181611919",
  destinationNumber: "+31612345678", reason: "completed", timestamp: new Date(+timestamp - 4000),
  destinationUser: null, contactName: null, _count: { notes: 1 } };
const fixture = { ...pbx };
const link = { id: pairPrefix + voysId, callId: pbxId };
const automatic = { id: pbxId + "-note", callId: pbxId, note: "Privéconcept · controleer per dossier\nRegel.",
  createdBy: "Umbrel · 201", createdAt: timestamp };
const privateNote = { ...automatic, id: "hand", note: "Privé van de eigenaar", createdBy: "Eigenaar" };
const voysNote = { ...privateNote, id: "voys-note", callId: voysId, note: "Gewone kantoornotitie" };
let user: string | null = staff;
let account = { active: true, role: "Binnendienst" };
let links = [link];
let deletes = 0;
let stored = automatic;
let listWhere: unknown;
let list: (typeof voys | typeof fixture)[] = [voys];

function stub(path: string, value: unknown) {
  const resolved = load.resolve(path);
  load.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: value } as NodeJS.Module;
}
stub("../auth", { auth: async () => user ? { user: { id: user } } : null });
stub("../prisma", { prisma: {
  user: { findUnique: async () => account },
  call: {
    findFirst: async ({ where }: { where: { OR: { id: string }[] } }) =>
      where.OR[0].id === voysId ? voys : where.OR[0].id === pbxId ? fixture : null,
    findMany: async ({ where, include, select }: {
      where: { id?: { in?: string[] } }; include?: unknown; select?: { notes?: unknown };
    }) => {
      if (include) { listWhere = where; return list; }
      if (select?.notes) return [{ ...fixture, notes: [stored] }];
      return [voys, fixture].filter(row => where.id?.in?.includes(row.id));
    },
    count: async () => list.length,
  },
  pbxEvent: { findUnique: async () => links[0] ?? null, findMany: async () => links },
  callNote: {
    findFirst: async () => stored,
    findMany: async ({ where }: { where: { callId: string; NOT?: { id: string } } }) =>
      [stored, privateNote, voysNote].filter(note => note.callId === where.callId && note.id !== where.NOT?.id),
    deleteMany: async () => { deletes++; },
  },
} });
const { GET, DELETE } = load("../../app/api/calls/[id]/notes/route");
const { GET: calls } = load("../../app/api/calls/route");
process.env.WEBPHONE_USER_ID = owner;
process.env.N8N_WEBHOOK_SECRET = "fixture-secret";

function request(id: string, view = "?weergave=telefonie", options?: ConstructorParameters<typeof NextRequest>[1]) {
  return GET(new NextRequest(`https://example.test/api/calls/${id}/notes${view}`, options),
    { params: Promise.resolve({ id }) });
}

test("collega leest gekoppeld automatisch concept naast de gewone notitie", async () => {
  const response = await request(voysId);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  const data = await response.json();
  assert.deepEqual(data.notes.map((note: { id: string }) => note.id), [voysNote.id]);
  assert.match(data.automatic201.note, /^Automatisch concept ·/);
  assert.equal(stored.note, automatic.note);
  assert.equal((await (await request(voysId, "")).json()).automatic201, undefined);
});

test("alleen actieve interne gebruikers, zonder toegang voor n8n of proefgesprekken", async () => {
  account = { active: false, role: "Binnendienst" };
  assert.equal((await request(pbxId)).status, 404);
  assert.equal((await (await request(voysId)).json()).automatic201, undefined);
  account = { active: true, role: "Extern" };
  assert.equal((await request(pbxId)).status, 404);
  account = { active: true, role: "Makelaar & Taxateur" };
  fixture.contactName = "PBX 201 · systeemproef";
  assert.equal((await request(pbxId)).status, 404);
  assert.equal((await (await request(voysId)).json()).automatic201, undefined);
  fixture.contactName = pbx.contactName;
  stored = { ...automatic, id: "geen-automatische-notitie" };
  assert.equal((await request(pbxId)).status, 404);
  stored = automatic;
  user = null;
  const options = { headers: { "x-webhook-secret": "fixture-secret" } };
  assert.equal((await request(pbxId, "?weergave=telefonie", options)).status, 404);
  assert.equal((await (await request(voysId, "?weergave=telefonie", options)).json()).automatic201, undefined);
  user = staff;
});

test("dubbelzinnige koppeling valt terug op een losse alleen-lezen weergave", async () => {
  links = [link, { ...link, id: pairPrefix + "ander-voys" }];
  assert.equal((await (await request(voysId)).json()).automatic201, undefined);
  const { notes, automatic201, readOnly201 } = await (await request(pbxId)).json();
  assert.deepEqual(notes, []);
  assert.match(automatic201.note, /^Automatisch concept/);
  assert.equal(readOnly201, true);
  links = [link];
});

test("eigenaar behoudt handnotities, het echte automatische concept blijft alleen-lezen", async () => {
  user = owner;
  const data = await (await request(pbxId, "?weergave=telefonie&prive=1")).json();
  assert.equal(data.automatic201, undefined);
  assert.deepEqual(data.notes.map((note: { id: string }) => note.id), [privateNote.id]);
  const remove = (noteId?: string) => DELETE(new NextRequest(`https://example.test/api/calls/${pbxId}/notes`, {
    method: "DELETE", body: JSON.stringify({ noteId }),
  }), { params: Promise.resolve({ id: pbxId }) });
  assert.equal((await remove()).status, 400);
  assert.equal((await remove(automatic.id)).status, 403);
  assert.equal((await remove(privateNote.id)).status, 200);
  assert.equal(deletes, 1);
  user = staff;
  assert.equal((await remove(privateNote.id)).status, 404);
  assert.equal(deletes, 1);
});

test("Telefonie telt eenmaal een automatisch concept en houdt de privételling afgeschermd", async () => {
  const response = () => calls(new NextRequest("https://example.test/api/calls?weergave=telefonie"));
  const paired = await (await response()).json();
  assert.equal(paired.calls[0]._count.notes, 2);
  assert.equal(paired.calls[0].private201, undefined);
  assert.match(JSON.stringify(listWhere), /notIn/);
  user = owner;
  const ownerList = await (await response()).json();
  assert.equal(ownerList.calls[0]._count.notes, 2);
  assert.deepEqual(ownerList.calls[0].private201, { id: pbxId, notes: 1 });
  user = staff;
  links = [];
  list = [fixture];
  const standalone = await (await response()).json();
  assert.equal(standalone.calls[0]._count.notes, 1);
  assert.equal(standalone.calls[0].destinationUser, null);
  assert.equal(standalone.calls[0].readOnly201, true);
  links = [link];
  list = [voys];
});
