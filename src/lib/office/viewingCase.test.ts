import assert from "node:assert/strict";
import { test } from "node:test";
import type { FollowUpDraft, MoveCase } from "@prisma/client";
import { type Db } from "./audit";
import { DAY, digest, noticeText } from "./moveRules";
import { skipDecision, nextDecision } from "./decision";
import {
  availableForViewing,
  bindViewing,
  claimViewing,
  finishSend,
  matchesViewing,
  syncedEdit,
  unchangedLinks,
} from "./viewingCase";
import { Stale } from "./work";

const now = new Date();
const wa = {
  id: "draft",
  agendaAfspraakId: "a",
  recipientPhone: "0611111111",
  purpose: "bezichtiging_followup",
  channel: "whatsapp",
  body: "Test",
  mauticContactId: 9,
  sentAt: null,
  status: "draft",
  updatedAt: now,
} as FollowUpDraft;
function store() {
  let c = {
    id: "case",
    contactId: 9,
    state: "wachten",
    version: 1,
    due: new Date(+now + 3 * DAY),
    notBefore: null,
    viewingDraftId: null,
  } as MoveCase;
  const changes: string[] = [];
  const tx = {
    moveCase: {
      findUnique: async () => c,
      findUniqueOrThrow: async () => c,
      updateMany: async ({
        where,
        data,
      }: {
        where: MoveCase;
        data: MoveCase;
      }) => {
        if (where.version !== c.version || where.state !== c.state)
          return { count: 0 };
        c = { ...c, ...data, version: c.version + 1 };
        return { count: 1 };
      },
    },
    moveChange: {
      findFirst: async () => null,
      create: async ({ data }: { data: { action: string } }) =>
        changes.push(data.action),
    },
    followUpDraft: { findFirst: async () => null },
    moveSource: { findMany: async () => [{ due: new Date(+now + 3 * DAY) }] },
  } as unknown as Db;
  return { tx, c: () => c, changes };
}
test("Eén actief concept per persoon en de Move-aanvraag blijft bewaard na WhatsApp", async () => {
  const { tx, c, changes } = store();
  assert.ok(availableForViewing(c(), now));
  await bindViewing(tx, wa, { expected: 1, hash: "test" }, "Voorbeeld");
  const original = c();
  assert.ok(matchesViewing(original, wa));
  assert.ok(!availableForViewing(original, now));
  await assert.rejects(
    bindViewing(tx, wa, { expected: 1, hash: "test" }, "Dubbel"),
    Stale,
  );
  const edited = {
    ...wa,
    body: "Nieuwe tekst",
    updatedAt: new Date(+now + 10),
  };
  await syncedEdit(tx, wa, edited, "medewerker");
  assert.equal(c().notice, null);
  assert.equal(c().body, null);
  assert.ok(!matchesViewing(c(), wa));
  await assert.rejects(claimViewing(tx, wa, "oude reactie", original), Stale);
  const approved = {
    ...edited,
    status: "approved",
    updatedAt: new Date(+now + 20),
  };
  await syncedEdit(tx, edited, approved, "medewerker");
  const reviewed = c();
  await claimViewing(tx, approved, "medewerker", reviewed);
  await assert.rejects(claimViewing(tx, approved, "dubbel", reviewed), Stale);
  assert.equal(c().state, "verzenden");
  await finishSend(
    tx,
    { ...approved, status: "sent", sentAt: new Date() },
    "medewerker",
  );
  assert.equal(c().state, "wachten");
  assert.equal(c().viewingDraftId, null);
  assert.ok(+c().due >= +now + 14 * DAY);
  assert.ok(!availableForViewing(c(), new Date()));
  assert.equal(changes.filter((x) => x === "WhatsApp verzonden").length, 1);
});
test("Afwijzen sluit alleen de eigen bezichtiging, onzeker blijft geblokkeerd", async () => {
  const { tx, c } = store();
  await bindViewing(tx, wa, { expected: 1, hash: "test" }, "Test");
  await syncedEdit(tx, wa, { ...wa, status: "rejected" }, "actor");
  assert.equal(c().state, "wachten");
  assert.equal(c().viewingDraftId, null);
  await bindViewing(tx, wa, { expected: c().version, hash: "test" }, "Test");
  await claimViewing(tx, wa, "actor", c());
  await finishSend(tx, { ...wa, status: "uncertain" }, "actor");
  assert.equal(c().state, "onzeker");
  assert.ok(!availableForViewing(c(), new Date()));
});
test("Geen automatische vrijgave bij wachttijd, vreemde versie of privéconcept", () => {
  const { c } = store();
  for (const state of [
    "controle",
    "schrijven",
    "nakijken",
    "verzenden",
    "onzeker",
  ]) {
    assert.equal(availableForViewing({ ...c(), state }, now), false);
  }
  assert.ok(!availableForViewing({ ...c(), feedback: "korter" }, now));
  assert.ok(
    !availableForViewing({ ...c(), notBefore: new Date(+now + DAY) }, now),
  );
  const row = { ...c(), viewingDraftId: wa.id, viewingVersion: wa.updatedAt };
  for (const d of [
    { ...wa, purpose: "bezichtiging_followup_persoonlijk" },
    { ...wa, channel: "email" },
    { ...wa, mauticContactId: 10 },
    { ...wa, sentAt: now },
  ]) {
    assert.equal(matchesViewing(row, d), false);
  }
  assert.match(noticeText(row, "TEST"), /dit WhatsApp-bericht/);
  assert.doesNotMatch(noticeText(row, "TEST"), /via Mautic/);
  assert.ok(!unchangedLinks("geen link", "www.onbekend.nl"));
  assert.ok(
    unchangedLinks(
      "https://www.example.org/?rcode=1",
      "Dit is de pagina https://www.example.org/?rcode=1",
    ),
  );
});
test("De opgeslagen afweging overleeft een herstart, nieuwe marktuitkomsten maken hem ongeldig", async () => {
  const future = new Date(+now + DAY);
  const quiet = {
    hash: "a",
    status: "quiet",
    nextCheck: future,
    marketQuery: null,
    marketHash: null,
  };
  assert.ok(await skipDecision(quiet, "a", now, undefined));
  assert.ok(!(await skipDecision(quiet, "b", now, undefined)));
  assert.ok(!(await skipDecision(quiet, "a", future, undefined)));
  assert.ok(
    await skipDecision({ ...quiet, status: "busy" }, "b", now, undefined),
  );
  const query = {
    cities: ["Testdorp"],
    minPrice: null,
    maxPrice: null,
    keywords: [],
    bedrooms: null,
    kind: null,
  };
  const saved = { ...quiet, marketQuery: query, marketHash: digest([]) };
  assert.ok(await skipDecision(saved, "a", now, async () => []));
  assert.ok(
    !(await skipDecision(saved, "a", now, async () => [
      {
        title: "Voorbeeld",
        url: "",
        city: "Testdorp",
        price: 1,
        description: "test",
      },
    ])),
  );
  assert.equal(+nextDecision(now, "", future), +future);
  assert.ok(
    +nextDecision(now, "Vanmiddag 15:00 terugkomen", future) <=
      +now + 6 * 3600000,
  );
});
