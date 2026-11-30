import test from "node:test";
import assert from "node:assert/strict";
import { readAgendaContactPreview } from "./agendaContactPreview";
import { eligibleViewing } from "./viewingContactImport";

const address = "Voorbeeldstraat 1, Voorbeeldstad";
const type = "Bezichtiging (planner)";
const header = [`<b>${type}: ${address}</b>`, address, "Definitief", `Locatie: ${address}`];
const contact = ["Mevrouw J. de Vries", "Mobiel: +31600000001", "Email: 'j@example.invalid'"];
const html = (lines: string[]) => lines.join("\n<br>\n") + "\n<br>";
const parse = (lines: string[]) => readAgendaContactPreview(html(lines), type, address, "Definitief");

test("individuele plannerafspraak met de contactsectie uit de dagweergave", () => {
  assert.deepEqual(parse([...header, ...contact]), {
    firstname: "J.",
    lastname: "de Vries",
    email: "j@example.invalid",
    mobile: "+31600000001",
    phone: "",
  });
});
test("bij een afwijkend adres, extra ontvanger, vrije memo of ontbrekende identiteit blijft de koppeling open", () => {
  for (const rows of [
    [...header, ...contact, "Email: 'ander@example.invalid'"],
    [...header, "Interne tekst: notitie", ...contact],
    [...header, "Bezichtiging", contact[2]],
    [...header, contact[0], contact[1]],
    ["<b>ander</b>", ...header.slice(1), ...contact],
  ]) {
    assert.equal(parse(rows), null);
  }
});
test("de agenda-import gebruikt uitsluitend actieve individuele afspraken met beide Realworks-sleutels", () => {
  const a = {
    systemid: 1,
    agtype: type,
    agdescr: address,
    agstatus: "Definitief",
    aginactive: false,
    agrcode: "101",
    relationRelationid: "202",
    mauticContactId: null,
  };
  assert.equal(eligibleViewing(a), true);
  for (const other of [
    { agtype: "Bezichtigingsblok (planner)" },
    { agtype: "Verkoopgesprek" },
    { agstatus: "Geannuleerd" },
    { aginactive: true },
    { agrcode: "0" },
    { relationRelationid: null },
  ])
    assert.equal(eligibleViewing({ ...a, ...other }), false);
});

test("een expliciete aanhef met alleen een achternaam blijft een persoon", () => {
  assert.deepEqual(parse([...header, "De heer Voorbeeld", contact[2]]), {
    firstname: "", lastname: "Voorbeeld", email: "j@example.invalid", mobile: "", phone: "",
  });
});

test("een zakelijke Realworks-relatie behoudt de volledige organisatienaam", () => {
  const org = readAgendaContactPreview(html([...header, "Voorbeeld & Co B.V.", contact[2]]), type, address, "Definitief", "B");
  assert.deepEqual(org, { company: "Voorbeeld & Co B.V.", firstname: "", lastname: "", email: "j@example.invalid", mobile: "", phone: "" });
});
