import test from "node:test";
import assert from "node:assert/strict";
import { invoer, past, type Tip } from "./buurttips";
const id = "a".repeat(64);
const tip = {
  id,
  plaats: "Oostvoorne",
  titel: "Voetpad",
  wijk: "Oostvoorne",
  buurt: "Goudhoek",
  thema: "Buiten",
  details: "bever genoemd",
  fase: "Nieuw",
  notitie: "Café",
} as Tip;
test("buurttips zoeken in feiten, plaats en eigen notities", () => {
  assert.equal(
    past(tip, "CAFE bever", "Oostvoorne", "Oostvoorne", "Buiten", ""),
    true,
  );
  assert.equal(past(tip, "bever", "Spijkenisse", "", "", ""), false);
  assert.equal(past({ ...tip, fase: "Terzijde" }, "", "", "", "", ""), false);
  assert.equal(
    past({ ...tip, fase: "Terzijde" }, "", "", "", "", "Terzijde"),
    true,
  );
});
test("buurttips accepteren alleen geldige redactievelden en weigeren dossierlinks", () => {
  const v = { id, notitie: " Zelf controleren ", fase: "Video-idee" };
  assert.deepEqual(invoer({ ...v, lat: 3 }), {
    ...v,
    notitie: "Zelf controleren",
  });
  for (const x of [
    { id: "test" },
    { fase: "Gepubliceerd" },
    { notitie: "https://move.nl/bezichtigings-dossier/test" },
    { notitie: "a".repeat(801) },
  ])
    assert.equal(invoer({ ...v, ...x }), null);
});

test("opvallende details zijn een redactionele selectie", async () => {
  const { bijzonder } = await import("./buurttips");
  assert.equal(bijzonder(tip), true);
  assert.equal(bijzonder({ ...tip, details: "wandelen" }), false);
});

test("straatnaam Beverveen is geen beverwaarneming", async () => {
  const { bijzonder } = await import("./buurttips");
  assert.equal(
    bijzonder({ ...tip, titel: "Winkels Beverveen", details: "" }),
    false,
  );
});

test("verhalen vóór losse tips, ook vindbaar op de nieuwe kijkersvraag", async () => {
  const { volgorde } = await import("./buurttips");
  const met = (klasse: string) => ({
    ...tip,
    verhaal: {
      klasse,
      toelichting: true,
      methode: "Regels 1",
      beoordeeld: "2026-12-28",
      vraag: "Wie versiert de straat?",
      soort: "Traditie",
      aanleiding: "Kerst",
      controle: "Navragen",
      bron: "",
    },
  });
  const selectie = [
    tip,
    met("Achtergrond"),
    met("Verkennen"),
    met("Verhaal"),
  ].sort(volgorde);
  assert.deepEqual(
    selectie.map((t) => t.verhaal?.klasse),
    ["Verhaal", "Verkennen", "Achtergrond", undefined],
  );
  assert.ok(past(selectie[0], "kerst versiert", "", "", "", ""));
  assert.equal(past(tip, "kerst", "", "", "", ""), false);
});
