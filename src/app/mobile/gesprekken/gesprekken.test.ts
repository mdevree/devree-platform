import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { callSearch } from "../../../lib/callHistoryFilter";
import { NextRequest } from "next/server";

// Exercise the production page and POST handler without account data or outbound hooks.
const load = createRequire(__filename);
let user: { user: { id: string; name: string } } | null = { user: { id: "staff", name: "Test" } };
let writes = 0;
const notes = new Map<string, { id: string; callId: string; note: string }>();
const record = {
  id: "fixture-call", callId: "office-fixture", timestamp: new Date("2026-11-30T13:09:00Z"),
  status: "ended", reason: "completed", direction: "inbound", contactName: "Voorbeeldcontact",
  callerNumber: "0100000000", destinationNumber: "", project: null, _count: { notes: 0 },
};
function stub(path: string, value: unknown) {
  const resolved = load.resolve(path);
  load.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: value } as NodeJS.Module;
}
stub("../../../lib/auth", { auth: async () => user });
stub("../../../lib/prisma", { prisma: {
  $queryRaw: async () => [{ id: BigInt(7), name: "Nieuwe mobiele naam" }],
  call: { findFirst: async () => record, findMany: async () => [{ ...record, mauticContactId: 7 }],
    findUnique: async () => ({ ...record, mauticContactId: 7, notes: [] }) },
  callNote: {
    create: async ({ data }: { data: { id: string; callId: string; note: string } }) => {
      if (notes.has(data.id)) throw Object.assign(new Error("Duplicate"), { code: "P2002" });
      writes++; notes.set(data.id, data); return data;
    },
    findUnique: async ({ where }: { where: { id: string } }) => notes.get(where.id),
  },
} });
// Het notitieformulier gebruikt de clientrouter. Deze proef rendert de serverpagina.
stub("./OfficeNote", { OfficeNote: () => null });
const page = load("./page").default;
const { POST } = load("../../api/calls/[id]/notes/route");
const requestId = "22222222-2222-4222-8222-222222222222";
function save(note: string) {
  const req = new NextRequest("https://example.test/api/calls/fixture-call/notes", { method: "POST",
    body: JSON.stringify({ requestId, note }) });
  return POST(req, { params: Promise.resolve({ id: record.id }) });
}

test("kantoorlijst, terugkeer na login en opnieuw opslaan bij dezelfde oproep", async () => {
  delete process.env.CALL_NOTE_WEBHOOK_URL;
  const html = renderToStaticMarkup(await page({ searchParams: Promise.resolve({ q: "Nieuwe" }) }));
  assert.match(html, /Nieuwe mobiele naam/); assert.match(html, /14:09/); assert.match(html, /oproep=fixture-call/);
  const detail = renderToStaticMarkup(await page({ searchParams: Promise.resolve({ oproep: record.id }) }));
  assert.match(detail, /Nieuwe mobiele naam/);
  assert.match(detail, /contact-card\?id=7/);
  const responses = await Promise.all([save("Eén notitie"), save("Eén notitie")]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  assert.equal(writes, 1); assert.equal(notes.values().next().value?.callId, record.id);
  assert.equal((await save("Gewijzigde inhoud")).status, 409);
  user = null;
  assert.equal((await save("Eén notitie")).status, 401);
  await assert.rejects(() => page({ searchParams: Promise.resolve({}) }), error =>
    typeof error === "object" && error !== null && "digest" in error && String(error.digest).includes("/login?gesprekken=1"));
});

test("een nummer uit Recente oproepen vindt ook de Nederlandse schrijfwijzen", () => {
  const filter = JSON.stringify(callSearch("+31 6 0000 0000", {}));
  for (const value of ["+31600000000", "0600000000", "06-00000000"]) assert.ok(filter.includes(value));
});
