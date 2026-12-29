import { test } from "node:test";
import assert from "node:assert/strict";
import { moveTab, hubTab, legacyMove, legacyKansen, tabs } from "./hub";
import { chanceActions } from "./chance";

test("Oude links behouden selectie en openen alleen het bedoelde onderdeel", () => {
  assert.equal(
    legacyKansen({ kans: "x&y", lijst: "wacht", id: "a" }),
    "/opvolging?lijst=kansen&kans=x%26y",
  );
  for (const bron of ["zoekers", "vroege-signalen"])
    assert.equal(
      legacyKansen({}, bron),
      "/opvolging?lijst=kansen&bron=" + bron,
    );
  assert.equal(legacyMove("#zoekadvies"), "/opvolging#zoekadvies");
  assert.equal(legacyMove("#c-12"), "/opvolging?move=c-12#c-12");
  assert.equal(legacyMove("#//example.com"), "/opvolging");
  for (const key of ["project", "taak", "afspraak", "id", "move"])
    assert.equal(hubTab({ [key]: "x", lijst: "kansen" }), "werk");
  assert.equal(hubTab({ kans: "x" }), "kansen");
  assert.equal(hubTab({}), "werk");
  for (const [lijst] of tabs) assert.equal(hubTab({ lijst }), lijst);
});
test("Move toont elk zelfstandig dossier in één fase en verbergt gekoppelde dubbelen", () => {
  for (const s of ["wachten", "schrijven"]) assert.equal(moveTab(s), "wacht");
  for (const s of ["gesloten", "verzonden"])
    assert.equal(moveTab(s), "archief");
  for (const s of ["concept", "onzeker", "onbekend"])
    assert.equal(moveTab(s), "werk");
  assert.equal(moveTab("gekoppeld"), null);
});
const fresh = {
  status: "open",
  taskId: null,
  draftText: null,
  draftStatus: null,
};
test("Een oude registratie in Alles biedt geen nieuwe actie", () => {
  for (const status of ["done", "dismissed", "open", "onbekend"]) {
    const flags = chanceActions({ ...fresh, status }, status !== "open");
    assert.ok(Object.values(flags).every((v) => !v));
  }
  assert.ok(chanceActions(fresh, true).pickup);
  assert.ok(chanceActions(fresh, true).draft);
});
test("Maximaal één taak en geen dubbele conceptaanvraag", () => {
  assert.ok(!chanceActions({ ...fresh, taskId: "a" }, true).pickup);
  const picked = { ...fresh, status: "picked_up", taskId: "a" };
  assert.ok(!chanceActions(picked, false).pickup);
  assert.ok(chanceActions(picked, false).draft);
  for (const draftStatus of ["requested", "ready"])
    assert.ok(!chanceActions({ ...picked, draftStatus }, false).draft);
  assert.ok(!chanceActions({ ...fresh, draftText: "Bestaand" }, true).draft);
});
