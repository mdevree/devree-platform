import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  approvedVersion,
  command,
  dueDate,
  emailDigest,
  fingerprint,
  machine,
  validCopy,
} from "./moveRules";

test("Move behandelt voorkeursmomenten als Amsterdamse tijd en houdt rekening met werkdagen", () => {
  assert.equal(
    dueDate(["2027-01-06T15:00", "2027-01-04T15:00"])?.toISOString(),
    "2027-01-08T09:00:00.000Z",
  );
  assert.equal(
    dueDate(["2026-12-28T10:00"])?.toISOString(),
    "2026-12-30T09:00:00.000Z",
  );
  assert.equal(
    dueDate(["2026-12-31T12:00"])?.toISOString(),
    "2027-01-05T09:00:00.000Z",
  );
  assert.equal(
    dueDate(["2027-03-26T14:00"])?.toISOString(),
    "2027-03-31T08:00:00.000Z",
  );
  for (const bad of [
    [],
    ["2027-02-29T15:00"],
    ["2027-03-28T02:30"],
    ["2027-10-31T02:30"],
  ])
    assert.equal(dueDate(bad), null);
});
test("Doorsturen, wijzigingen en dubbele voorkeuren", () => {
  const key = (a: string[]) =>
    fingerprint(
      "Z111-222",
      "Voorbeeld 1",
      "Test",
      emailDigest(" A@EXAMPLE.ORG"),
      a,
    );
  assert.equal(key(["b", "a"]), key(["a", "b", "a"]));
  assert.notEqual(key(["a"]), key(["a", "c"]));
  assert.equal(emailDigest(" A@EXAMPLE.ORG"), emailDigest("a@example.org"));
});
test("Geen toestemming bij een voorbehoud of ander antwoord", () => {
  assert.equal(command("  Akkoord "), "send");
  for (const t of [
    "Akkoord maar korter",
    "geen akkoord",
    "akkoord\nNiet vandaag",
    "AKKOORD!",
    "doe maar",
    "",
  ])
    assert.notEqual(command(t), "send");
});
test("Dubbel akkoord, verlopen versie en gewijzigd dossier zijn ongeldig", () => {
  const c = {
    version: 3,
    state: "controle",
    until: new Date(100),
    contextHash: "a",
  };
  const ok = approvedVersion;
  assert.ok(ok(c, 3, "a", new Date(99)));
  assert.ok(!ok(c, 2, "a", new Date(99)));
  assert.ok(!ok(c, 3, "b", new Date(99)));
  assert.ok(!ok(c, 3, "a", new Date(100)));
  for (const state of ["verzenden", "onzeker", "verzonden", "wachten"])
    assert.ok(!ok({ ...c, state }, 3, "a", new Date(99)));
});
test("Geen sjablooncode, extra ontvanger of onbekende link", () => {
  const url = "https://www.devreemakelaardij.nl/voorbeeld/";
  for (const text of [
    "{contactfield=email}",
    "<img>",
    "https://example.org",
    "test@example.org",
    url + " " + url,
  ]) {
    assert.ok(!validCopy("Vraag", text, [url]));
  }
  assert.ok(validCopy("Vraag", "Goedendag,\n\n" + url, [url]));
  assert.ok(!validCopy("Vraag\nBCC", "voorbeeld", []));
});
test("De redactietoegang heeft geen toegang tot de inbox", () => {
  const old = process.env.N8N_WEBHOOK_SECRET;
  try {
    process.env.N8N_WEBHOOK_SECRET = "fictief";
    const header =
      "Bearer " +
      createHmac("sha256", "fictief")
        .update("devree-move-v1/editor")
        .digest("hex");
    assert.ok(!machine("inbox", header));
    assert.ok(machine("editor", header));
    assert.ok(!machine("editor", "Bearer fictief"));
  } finally {
    if (old === undefined) delete process.env.N8N_WEBHOOK_SECRET;
    else process.env.N8N_WEBHOOK_SECRET = old;
  }
});
