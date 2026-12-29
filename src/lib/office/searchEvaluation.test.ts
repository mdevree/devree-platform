import test from "node:test";
import assert from "node:assert/strict";
import {
  edit,
  revisions,
  week,
  snapshot,
  outcome,
  windowMs,
  type Reply,
} from "./searchMetrics";
import { due, type Measurement } from "./searchEvaluation";
import { firstChecks, mature, suggestions, type Item } from "./searchReport";
import { matchReply, searchReplySignal } from "../profile/searchFeedback";
import { DAY } from "./moveRules";

test("edit measures words once and distinguishes presentation from exact approval", () => {
  assert.equal(edit("Hallo wereld", "Hallo wereld").exact, true);
  assert.deepEqual(edit("Hallo!", "hallo"), {
    percent: 0,
    changes: 0,
    tags: ["Opmaak, hoofdletters of leestekens"],
    exact: false,
  });
  assert.equal(
    edit("Welke woning sprak u aan?", "Welke garagebox sprak u aan?").percent,
    20,
  );
  assert.equal(edit("Een tuin", "Een grote tuin").percent, 33.3);
  assert.deepEqual(
    edit("Beste Jan,\n\nZoekt u?", "Dag Jan,\n\nHeb je voorbeelden?").tags,
    ["Aanhef", "Naar je/jij", "Vraag gewijzigd", "Voorbeelden toegevoegd"],
  );
});
test("net comparison includes last second approval and distinguishes revisions even when reverted", () => {
  const log = [
    {
      id: 1,
      actor: "Kantoor",
      action: "aangemaakt",
      changes: { body: { van: null, naar: "eerste" } },
    },
    {
      id: 2,
      actor: "user",
      action: "bewaren",
      changes: { body: { van: "eerste", naar: "ander" } },
    },
    {
      id: 3,
      actor: "user",
      action: "goedgekeurd voor E-mail",
      changes: { body: { van: "ander", naar: "eerste" } },
    },
  ];
  const v = revisions(log, "eerste", new Set([2]));
  assert.deepEqual(
    v.steps.map((s) => s.by),
    ["Codex op aanwijzing", "Bij akkoord"],
  );
  assert.equal(v.net?.exact, true);
  assert.equal(revisions(log.slice(1), "eerste", new Set()).net, null);
});
test("Dutch week and weekly suggestion require distinct contacts", () => {
  assert.equal(week(new Date("2026-03-29T22:30Z")), "2026-03-30");
  const a = { contactId: 1, net: edit("Zoekt u?", "Heeft u voorbeelden?") };
  assert.equal(suggestions([a, a]).length, 0);
  assert.ok(
    suggestions([a, { ...a, contactId: 2 }]).some(
      (s) => s.label === "Voorbeelden toegevoegd",
    ),
  );
});
const sent = Date.parse("2026-12-29T10:00Z");
const reply: Reply = {
  id: "m1",
  at: sent + 50000,
  text: "Ik wil een tuin",
  channel: "WhatsApp",
};
const profile = {
  id: 1,
  email: "x@example.org",
  realworksSystemId: "1",
  aiProfile: null,
  zoekerData: null,
  aiHousingMotivation: null,
};
const wish = {
  key: "garden",
  value: true,
  label: "tuin",
  polarity: "want",
  hardRequirement: true,
};
const event = {
  source: "whatsapp_auto",
  messageId: "m1",
  receivedAt: new Date(reply.at).toISOString(),
  preferences: [wish],
  sourceText: reply.text,
};
const current = snapshot({
  ...profile,
  zoekerData: JSON.stringify({ personalPreferences: [event] }),
  aiProfile: JSON.stringify({ zoekvoorkeuren_uit_gesprekken: [event] }),
});
const base = snapshot(profile).base;
test("mirrored preferences and repeated replies are counted once and only against a real baseline", () => {
  const result = outcome(base, current, sent, [reply, reply]);
  assert.equal(result.linked, 1);
  assert.equal(result.newWishes, 1);
  assert.equal(result.minutes, 1);
  assert.equal(outcome(base, current, sent - windowMs, [reply]).response, null);
  assert.equal(outcome(base, current, sent + DAY, [reply]).response, null);
  assert.equal(outcome(null, current, sent, [reply]).linked, 0);
  assert.equal(outcome(current.base, current, sent, [reply]).linked, 0);
  assert.equal(
    outcome(base, current, sent, [{ ...reply, id: "other" }]).linked,
    0,
  );
  assert.equal(
    outcome(base, current, sent, [{ ...reply, channel: "E-mail" }]).linked,
    0,
  );
  assert.equal(outcome(base, current, sent - windowMs, []).linked, 0);
  assert.throws(() =>
    outcome({ ...base, identity: "different" }, current, sent, [reply]),
  );
  assert.throws(() =>
    snapshot({
      ...profile,
      aiProfile: '{"actuele_woonvoorkeuren":[]}',
      zoekerData: JSON.stringify({ activePersonalPreferences: [wish] }),
    }),
  );
});
test("new shared topics are hints only and no missing baseline is inferred", () => {
  const changed = snapshot({
    ...profile,
    aiHousingMotivation: "Een tuin gewenst",
  });
  const res = outcome(base, changed, sent, [reply]);
  assert.deepEqual(res.overlap, ["tuin"]);
  assert.equal(res.linked, 0);
  assert.deepEqual(outcome(null, changed, sent, [reply]).overlap, []);
});
test("only one uniquely quoted previous email can be matched", () => {
  const question = "Kunt u een voorbeeld noemen van een woning die u aansprak?";
  const send = {
    updatedAt: new Date(sent),
    title: "Test · E-mail",
    body: "Beste,\n\n" + question + "\n\nGroet",
  };
  const mail = {
    subject: "Re: Test",
    at: new Date(reply.at),
    id: 22,
    text: "Nog niks gevonden helaas",
    direction: "ontvangen" as const,
  };
  const raw = mail.text + "\n> " + question;
  assert.equal(matchReply(mail, raw, [send]), send);
  assert.equal(matchReply(mail, raw, [send, send]), undefined);
  assert.equal(matchReply(mail, mail.text, [send]), undefined);
  assert.equal(searchReplySignal(mail.text), "Zoekt nog");
  assert.equal(
    searchReplySignal("Wij hebben een huis gekocht."),
    "Aankoop gemeld",
  );
  assert.equal(searchReplySignal("Graag uitschrijven"), "Afmelding gevraagd");
  assert.equal(
    searchReplySignal("We hebben een woning gevonden."),
    "Woning gevonden",
  );
  assert.equal(searchReplySignal("Bedankt"), "Overige reactie");
});
test("signals trigger recheck, results stop after grace period and do not slow repeat scans", () => {
  const last = {
    sent,
    checked: sent,
    signalAt: sent,
    response: null,
  } as Measurement;
  assert.equal(due(last, sent, sent + 10000, sent), false);
  assert.equal(due(last, sent, sent + 10000, sent + 1), true);
  assert.equal(due(last, sent, sent + DAY, sent), true);
  assert.equal(
    due(
      { ...last, checked: sent + windowMs - 100 },
      sent,
      sent + windowMs,
      sent,
    ),
    true,
  );
  assert.equal(
    due({ ...last, complete: true }, sent, sent + windowMs + 2 * DAY, sent + 1),
    false,
  );
});
test("first search once across contact corrections, immature, failed and missing measurements excluded", () => {
  const a = {
    check: true,
    sourceKey: "zoekcheck/1/2/old",
    contactId: 1,
    updatedAt: new Date(sent),
    ready: true,
    stale: false,
    m: { response: "E-mail", baseline: false },
  } as Item;
  const b = {
    ...a,
    sourceKey: "zoekcheck/1/2/new",
    updatedAt: new Date(sent + DAY),
  };
  assert.deepEqual(firstChecks([b, a, { ...a, check: false }]), [a]);
  assert.deepEqual(
    mature([
      a,
      { ...a, ready: false },
      { ...a, stale: true },
      { ...a, m: { ...a.m!, failed: true } },
    ]),
    { total: 1, answers: 1, base: 0, wishes: 0 },
  );
});
