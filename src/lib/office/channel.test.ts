import { test } from "node:test";
import assert from "node:assert/strict";
import { advise, windowFits } from "./channel";
import { listingHash } from "./supply";
import { aggregate } from "./measurement";
import { DAY } from "./moveRules";

const input = { calls: [], notes: [], messages: [], confirmed: [] };
const now = new Date("2026-12-29T13:00:00Z");
const inbound = (ago: number, body = "Inhoudelijk bericht") => ({
  body,
  direction: "INBOUND",
  createdAt: new Date(+now - ago * DAY),
});
const preferred = {
  preferredChannel: "Bellen",
  preferredWindow: "Middag",
  preferenceAt: now,
};
test("Een eigen voorkeur gaat vóór activiteit. Tegenstrijdige wensen gaan naar kantoor", () => {
  const messages = [1, 2, 3, 4].map((i) => inbound(i));
  const history = { ...input, messages };
  assert.equal(advise(history, "E-mail").channelAdvice, "WhatsApp");
  assert.match(advise(history, "E-mail").adviceReason, /middag/);
  assert.equal(advise(history, "E-mail", preferred).channelAdvice, "Bellen");
  assert.equal(
    advise(
      { ...input, messages: [inbound(2, "Liever via WhatsApp")] },
      "E-mail",
      preferred,
    ).channelAdvice,
    "Eerst controleren",
  );
  assert.ok(windowFits(preferred, now));
  assert.ok(!windowFits(preferred, new Date(+now - 6 * 3600000)));
});
test("Veel appjes op één dag, uitgaande berichten en mislukte telefoontjes zijn geen voorkeur", () => {
  const messages = [
    inbound(0),
    inbound(0),
    inbound(0),
    { ...inbound(2), direction: "OUTBOUND" },
  ];
  const calls = [0, 1, 2, 3].map((i) => ({
    timestamp: new Date(+now - i * DAY),
    direction: "inbound",
    reason: "missed",
  }));
  assert.equal(
    advise({ ...input, messages, calls }, "E-mail").channelAdvice,
    "E-mail",
  );
  assert.equal(
    advise(
      { ...input, confirmed: ["Graag terugbellen over de afspraak."] },
      "WhatsApp",
    ).channelAdvice,
    "Bellen",
  );
});
test("Een nieuwe vraagprijs, status of mutatie maakt een eerdere broncontrole ongeldig", () => {
  const key = (price = 1, status = "beschikbaar", id = "a") =>
    listingHash("woning", "Plein 1", "Dorp", price, status, id);
  assert.notEqual(key(), key(2));
  assert.notEqual(key(), key(1, "verkocht"));
  assert.notEqual(key(), key(1, "beschikbaar", "b"));
});
test("Eén resultaat per contactpoging, gelijke meettermijn en geen aanname bij een ontbrekend antwoord", () => {
  const row = (action: string, age: number, outcome: string | null = null) => ({
    action,
    caseId: "voorbeeld",
    advice: "Bellen",
    createdAt: new Date(+now - age * DAY),
    outcome,
  });
  const result = aggregate(
    [
      row("Handmatig Bellen", 21, "In gesprek"),
      row("resultaat", 20, "Afspraak"),
      row("resultaat", 19, "Afspraak"),
      row("WhatsApp verzonden", 12),
      row("resultaat", 2, "Geholpen"),
      row("verzonden", 1),
    ],
    now,
  );
  assert.equal(result.groups[0].appointments, 1);
  assert.equal(result.groups[0].adviceMatched, 1);
  assert.equal(result.groups[1].known, 0);
  assert.equal(result.recent, 1);
});
