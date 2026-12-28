import test from "node:test";
import assert from "node:assert/strict";
import { parseCard, present, saveCard } from "./card";
import type { PrismaClient } from "@prisma/client";

const at = new Date("2026-12-28T10:00:00Z");
const input = {
  kern: "Zoekt een andere woning.",
  moment: "Buurtborrel",
  datum: "2027-01-09",
};
test("Lokale kalender, jaargrens en veertien dagen na het evenement", () => {
  const parsed = parseCard(input, at)!;
  assert.equal(parsed.from?.toISOString(), "2027-01-09T23:00:00.000Z");
  assert.equal(parsed.expires.toISOString(), "2027-01-23T23:00:00.000Z");
  const entry = {
    owner_key: "abc",
    happened: at,
    gist: input.kern,
    event_day: parsed.event,
    occasion: input.moment,
    expires: parsed.expires,
    ask_now: 1,
  };
  const view = (time: string) => present([entry], "abc", new Date(time));
  assert.equal(view("2027-01-09T22:59:59Z")?.tip, undefined);
  assert.match(
    view("2027-01-09T23:00:00Z")!.tip!,
    /9 januari 2027 · Buurtborrel/,
  );
  assert.equal(view("2027-01-23T22:59:59Z")?.until, "23 januari 2027");
  assert.equal(view("2027-01-23T23:00:00Z"), undefined);
  assert.equal(view("2027-08-01T10:00:00Z"), undefined);
  assert.equal(present([entry], "other", at), undefined);
  assert.equal(present([entry, entry], "abc", at), undefined);
});
test("Zomertijd, ongeldige datum en ongeschikte tekst", () => {
  const late = parseCard({ ...input, datum: "2027-01-25" }, at);
  assert.equal(late?.expires.toISOString(), "2027-02-08T23:00:00.000Z");
  const march = new Date("2027-03-19T10:00:00Z");
  assert.equal(
    parseCard({ ...input, datum: "2027-03-28" }, march)?.from?.toISOString(),
    "2027-03-28T22:00:00.000Z",
  );
  assert.equal(
    parseCard({ ...input, datum: "2027-02-31" }, march)?.occasion,
    null,
  );
  for (const kern of [
    "Jan Jansen krijgt chemotherapie.",
    "Verhuist naar de Kerkstraat.",
    "Adres 36",
    "Klant is ziek.",
    "<script>",
    "Salaris bekend.",
    "Geef wachtwoord door.",
  ])
    assert.equal(parseCard({ ...input, kern }, at), null);
});
test("Geen kaart bij meerdere relaties, beperking of onduidelijk dossier", async () => {
  let writes = 0,
    restricted = 0,
    n = 2;
  const db = {
    $queryRaw: async () =>
      Array.from({ length: n }, () => ({
        valid: 1,
        contact_id: 2,
        restricted,
      })),
    $executeRaw: async () => {
      writes++;
    },
  } as unknown as PrismaClient;
  const trySave = (topic: string) =>
    saveCard(
      db,
      "pbxspraak-" + "a".repeat(32),
      at,
      "0611111111",
      "Codex · rechtstreeks beluisterd\nOnderwerp — " +
        topic +
        "\n\nKern van het gesprek.",
      input,
    );
  await trySave("Taxatie");
  n = 1;
  restricted = 1;
  await trySave("Taxatie");
  restricted = 0;
  await trySave("Meerdere dossiers");
  assert.equal(writes, 0);
  await trySave("Taxatie");
  assert.equal(writes, 1);
});
