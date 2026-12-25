import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { NextRequest } from "next/server";
import { callEmitter } from "../callStream";

const load = createRequire(__filename);
function stub(path: string, exports: unknown) {
  const id = load.resolve(path);
  load.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
let who = "desk";
let matches = 1;
let existing = false;
let permitted = true;
let projectId: string | null = null;
stub("../pbx/spraakView", {
  speechAccess: async () => ({ shared: permitted ? "owner" : null }),
});
let release!: () => void;
const gate = new Promise<void>((resolve) => {
  release = resolve;
});
let announced!: () => void;
const ready = new Promise<void>((resolve) => {
  announced = resolve;
});
const body = {
  direction: "inbound",
  status: "created",
  call_id: "ring-test",
  timestamp: new Date().toISOString(),
  caller_number: "0611111111",
  destination_number: "0181611919",
};
const empty = async () => null;
stub("../auth", { auth: async () => ({ user: { id: who } }) });
stub("../prisma", {
  prisma: {
    appSetting: { findUnique: empty },
    user: { findUnique: async () => ({ active: true, role: "Binnendienst" }) },
    call: {
      findUnique: async () =>
        existing
          ? {
              direction: "inbound",
              status: "ringing",
              callerNumber: body.caller_number,
              mauticContactId: 42,
              projectId,
            }
          : null,
      findFirst: async () =>
        existing
          ? {
              id: "old",
              projectId: null,
              direction: "outbound",
              destinationNumber: body.caller_number,
              timestamp: new Date(Date.now() - 100000),
            }
          : null,
    },
    realworksSearcher: { findMany: async () => [] },
    agendaAfspraak: {
      findFirst: async () => ({ agbegin: new Date(), agtype: "Taxatie" }),
    },
    waMessage: { findFirst: empty },
    $queryRaw: async (sql: string[]) => {
      if (sql[0].includes("dv_profile_mail")) return [];
      if (sql[0].includes("dv_reviewed_calls"))
        return [
          {
            topic: "Bieding",
            needs_check: 1,
            destinationUser: "owner",
            note: "Codex · rechtstreeks beluisterd\nOnderwerp — Bieding\n\nVoorwaardelijk.\n\nVervolg — Kantoor belt.\n\nTe controleren — Akkoord.\n\n—— Eerdere notitie ——\nOude tekst",
          },
        ];
      return Array.from({ length: matches }, () => ({
        contact_id: BigInt(42),
        valid: 1,
        restricted: 0,
      }));
    },
  },
});
stub("../mautic", {
  searchContactByPhone: async () => {
    await gate;
    return { id: 42 };
  },
});
stub("../callProjects", { findAutoProjectForCall: empty });
stub("../voysCallState", {
  persistVoysCall: async (input: object) => ({
    call: { ...input, id: "test-row", mauticContactId: 42 },
  }),
});
process.env.WEBPHONE_DESK_USER_IDS = "desk";
process.env.N8N_WEBHOOK_SECRET = "test";
const { POST } = load("../../app/api/calls/webhook/route");
const { GET } = load("../../app/api/calls/briefing/route");
const get = () =>
  GET(new Request("https://example.test/api/calls/briefing?callId=ring-test"));
test(
  "Incoming created → ringing → ended. Preview while CRM is still blocked. No brief in SSE.",
  { timeout: 3000 },
  async (t) => {
    const events: string[] = [];
    t.after(
      callEmitter.subscribe((e) => {
        events.push(e.type);
        if (e.type === "call-preview") announced();
        assert.doesNotMatch(JSON.stringify(e), /Taxatie/);
      }),
    );
    const send = (status: string) =>
      POST(
        new NextRequest("https://example.test/api/calls/webhook", {
          method: "POST",
          headers: { "x-webhook-secret": "test" },
          body: JSON.stringify({ ...body, status }),
        }),
      );
    const first = send("created");
    await ready;
    const card = await (await get()).json();
    assert.equal(card.contactId, 42);
    assert.match(card.lines[0], /Taxatie/);
    const details = () =>
      GET(
        new Request(
          "https://example.test/api/calls/briefing?callId=ring-test&detail=1",
        ),
      );
    assert.equal((await details()).status, 404);
    existing = true;
    const brief = await (await get()).json();
    assert.match(brief.lines.join(" "), /Bieding/);
    assert.doesNotMatch(
      JSON.stringify(brief),
      /Kantoor belt|Voorwaardelijk|Oude tekst/,
    );
    const expanded = await (await details()).json();
    assert.equal(expanded.detail.next, "Kantoor belt.");
    assert.doesNotMatch(JSON.stringify(expanded), /Oude tekst|Voorwaardelijk/);
    projectId = "ander";
    assert.equal((await details()).status, 404);
    assert.equal((await (await get()).json()).hasContext, false);
    projectId = null;
    permitted = false;
    assert.equal((await details()).status, 404);
    existing = false;
    who = "other";
    assert.equal((await get()).status, 403);
    who = "desk";
    matches = 2;
    assert.equal((await (await get()).json()).shared, true);
    release();
    assert.equal((await first).status, 200);
    await send("ringing");
    await send("ended");
    assert.equal((await get()).status, 404);
    assert.deepEqual(events, [
      "call-preview",
      "call-ringing",
      "call-ringing",
      "call-ended",
    ]);
  },
);
