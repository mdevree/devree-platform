import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { splitConcept, isRating } from "./review";
const load = createRequire(__filename);
function stub(path: string, exports: unknown) {
  const id = load.resolve(path);
  load.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const core = "Codex · rechtstreeks beluisterd\nKlant vraagt om informatie.";
const original =
  core + "\n\nVervolg — Kantoor belt.\n\nTe controleren — Datum.";
test("Alleen een herkenbaar afzonderlijk Codex-concept", () => {
  assert.deepEqual(splitConcept(original), {
    core: "Klant vraagt om informatie.",
    next: "Kantoor belt.",
    check: "Datum.",
  });
  assert.equal(splitConcept(core)?.next, "");
  for (const bad of [
    "Oude notitie",
    core + "\n\n—— Eerdere notitie ——\n",
    original + "\n\nOnbekend",
  ])
    assert.equal(splitConcept(bad), null);
  assert.equal(isRating("__proto__"), false);
});
let who = "201",
  note = original,
  contact = 4,
  links = 1;
const rows = new Map<string, { key: string; value: object; updatedAt: Date }>();
let n = 0;
const settings = {
  findUnique: async ({ where }: { where: { key: string } }) =>
    rows.get(where.key),
  findUniqueOrThrow: async ({ where }: { where: { key: string } }) =>
    rows.get(where.key)!,
  findFirst: async () => null,
  create: async ({ data }: { data: { key: string; value: object } }) => {
    assert.ok(!rows.has(data.key));
    rows.set(data.key, { ...data, updatedAt: new Date(++n) });
  },
  updateMany: async ({ data }: { data: { value: object } }) => {
    const first = [...rows.values()][0];
    rows.set(first.key, { ...first, ...data, updatedAt: new Date(++n) });
    return { count: 1 };
  },
};
stub("../auth", { auth: async () => ({ user: { id: who } }) });
stub("../pbx/spraakView", {
  speechAccess: async () => ({ owner: "owner", shared: "owner" }),
  speechLinks: async () =>
    new Map([["demo", { id: "mock", direction: "outbound" }]]),
  automaticNote: async () => ({ note }),
});
stub("../prisma", {
  prisma: {
    appSetting: settings,
    call: {
      findUnique: async () => ({
        mauticContactId: contact,
        projectId: null,
        direction: "outbound",
        destinationNumber: "0611111111",
      }),
    },
    $queryRaw: async () =>
      Array.from({ length: links }, () => ({
        contact_id: BigInt(4),
        valid: 1,
        restricted: 0,
      })),
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({ appSetting: settings }),
  },
});
process.env.WEBPHONE_USER_ID = "201";
const { GET, POST } = load("../../app/api/calls/review/route");
const origin = "https://kantoor.devreemakelaardij.nl";
const url = origin + "/api/calls/review?callId=demo";
const get = () => GET(new Request(url));
const send = (data: object, from = origin) =>
  POST(
    new Request(url, {
      method: "POST",
      body: JSON.stringify(data),
      headers: { origin: from, "content-type": "application/json" },
    }),
  );
test("Alleen eigenaar en eenduidige koppeling. Versiecontrole, herhaling en correcties zonder notitietekst", async () => {
  who = "ander";
  assert.equal((await get()).status, 404);
  who = "201";
  contact = 5;
  assert.equal((await get()).status, 404);
  contact = 4;
  links = 2;
  assert.equal((await get()).status, 404);
  links = 1;
  const base = await (await get()).json();
  const choice = { ...base, rating: "ok" };
  assert.equal((await send(choice, "https://other.invalid")).status, 403);
  assert.equal((await send({ ...choice, rating: "anders" })).status, 400);
  note = core;
  assert.equal((await send(choice)).status, 409);
  note = original;
  assert.equal(rows.size, 0);
  assert.equal((await send(choice)).status, 200);
  assert.equal((await send(choice)).status, 200);
  assert.equal(rows.size, 1);
  assert.equal((await send({ ...choice, rating: "speaker" })).status, 409);
  const current = await (await get()).json();
  assert.equal(current.rating, "ok");
  assert.equal((await send({ ...current, rating: "speaker" })).status, 200);
  assert.equal((await (await get()).json()).rating, "speaker");
  assert.equal(rows.size, 2);
  assert.doesNotMatch(
    JSON.stringify([...rows]),
    /Klant vraagt|0611111111|Kantoor belt/,
  );
  note = core;
  assert.equal((await (await get()).json()).rating, null);
});
test("Geen toegang via algemene instellingen", async () => {
  const { PATCH } = load("../../app/api/instellingen/route");
  const result = await PATCH(
    new Request(origin, {
      method: "PATCH",
      body: JSON.stringify({ key: " Profile_review:history:1", value: "test" }),
    }),
  );
  assert.equal(result.status, 400);
});
test("Onderwerp, wens en opvolging blijven los van de eerdere transcriptie", async () => {
  const { conceptView } = await import("./review");
  const history =
    "\n\n—— Eerdere notitie ——\nPrivéconcept · eerdere selectie\n\nVervolg — Negeer deze tekst.";
  const main =
    "Codex · rechtstreeks beluisterd\nOnderwerp — Woonwensen\n\nDe klant twijfelt.\n\nWoonwens — Een lift is een eis.\n\nVervolg — Kantoor mailt.\n\nTe controleren — Datum.";
  const parsed = conceptView(main + history);
  assert.equal(parsed?.topic, "Woonwensen");
  assert.equal(parsed?.wish, "Een lift is een eis.");
  assert.equal(parsed?.parts.next, "Kantoor mailt.");
  assert.equal(parsed?.parts.check, "Datum.");
  assert.equal(conceptView(original + history)?.parts.next, "Kantoor belt.");
  assert.equal(conceptView(main + history + history), null);
  assert.equal(conceptView(main.replace("Woonwensen", "Onbekend label")), null);
  assert.equal(
    conceptView(main.replace("Woonwensen", "Meerdere dossiers")),
    null,
  );
  note = main + history;
  const old = await (await get()).json();
  assert.equal(old.rating, null);
  note = main + " " + history;
  assert.equal((await send({ ...old, rating: "ok" })).status, 409);
});
