import test from "node:test";
import assert from "node:assert/strict";
import { mapMauticContactFull } from "./mautic";
import { mirrorSearchProfile, sameRealworks } from "./searcherComparison";

const a = { criteriaName: "PRICE", criteriaType: "HARD", extra: 1 };
const b = { criteriaName: "LIFT", criteriaType: "SOFT", extra: 2 };
function profile(rules = [a, b, a]) {
  const criteria = { hardSoftCriteria: rules, dateLastChanged: "2026-12-01", areas: [1, 2] };
  return {
    source: "Realworks", summary: "Voorbeeld",
    searchers: [1, 2].map((id) => ({
      searcherId: String(id), criteria: structuredClone(criteria), sourceDetails: structuredClone(criteria),
      results: [{ exchangeObjectId: 1, dateViewed: null }, { exchangeObjectId: 2, dateViewed: null }],
    })),
  };
}

test("rule ordering alone has no effect, input is unchanged and duplicate counts matter", () => {
  const before = profile();
  const after = profile([b, a, a]);
  const originals = structuredClone([before, after]);
  assert.ok(sameRealworks(before, after));
  assert.deepEqual([before, after], originals);
  assert.ok(!sameRealworks(before, profile([b, a])));
  assert.ok(!sameRealworks(before, profile([a, a, { ...b, criteriaType: "HARD" }])));
  assert.ok(!sameRealworks(before, profile([a, a, { ...b, extra: 3 }])));
});

test("date, areas, result ordering, owner assignment and summary are compared", () => {
  const before = profile();
  for (const edit of ["date", "location", "results", "id", "summary", "profiles"]) {
    const after = profile([a, a, b]);
    const searcher = after.searchers[1];
    for (const block of [searcher.criteria, searcher.sourceDetails]) {
      if (edit === "date") block.dateLastChanged = "2026-12-02";
      if (edit === "location") block.areas.reverse();
    }
    if (edit === "results") searcher.results.reverse();
    if (edit === "id") searcher.searcherId = "3";
    if (edit === "summary") after.summary += " aangepast";
    if (edit === "profiles") after.searchers.reverse();
    assert.equal(sameRealworks(before, after), false, edit);
  }
});

test("invalid or inconsistent criteria cannot suppress a change", () => {
  const inconsistent = profile();
  inconsistent.searchers[0].sourceDetails.hardSoftCriteria = [b, a, a];
  assert.ok(!sameRealworks(profile(), inconsistent));
  for (const bad of [{ ...a, criteriaName: "" }, { ...a, criteriaType: "OTHER" }]) {
    assert.ok(!sameRealworks(profile([bad, b]), profile([b, bad])));
  }
  assert.ok(!sameRealworks(null, profile()));
});

function setup() {
  const contact = { id: 8, zoekerData: JSON.stringify({
    realworks: profile(), activePersonalPreferences: [{ label: "Tuin" }],
    projectstatus: "bewaren",
  }), contactTypeZoeker: "1" };
  const ops: string[] = [];
  const saved = { ...contact };
  const api = {
    write: async (id: number, fields: { zoeker_data: string; contact_type_zoeker: number }) => {
      ops.push("PATCH");
      saved.zoekerData = fields.zoeker_data;
      saved.contactTypeZoeker = String(fields.contact_type_zoeker);
      return {id};
    },
    read: async (id: number) => {
      ops.push("GET");
      assert.equal(id, 8);
      return saved;
    },
  };
  return { api, ops, contact, saved };
}

test("no write for identical meaning even if flag is missing or differs", async () => {
  const { contact, api, ops } = setup();
  const after = profile([b, a, a]);
  assert.equal(await mirrorSearchProfile(8, contact, after, true, api), "unchanged");
  for (const contactTypeZoeker of [null, "0", "unknown"]) {
    assert.equal(await mirrorSearchProfile(8, { ...contact, contactTypeZoeker }, after, true, api), "flag_mismatch");
  }
  assert.deepEqual(ops, []);
});

test("only Realworks field changes, preferences and existing data survive explicit GET", async () => {
  const { api, contact, ops, saved } = setup();
  const after = profile([a]);
  assert.equal(await mirrorSearchProfile(8, contact, after, false, api), "verified");
  assert.deepEqual(ops, ["PATCH", "GET"]);
  assert.deepEqual(JSON.parse(saved.zoekerData), {...JSON.parse(contact.zoekerData), realworks: after});
  assert.equal(saved.contactTypeZoeker, "0");
});

test("timeout after successful write is resolved by readback, not a second write", async () => {
  const { api, contact, ops } = setup();
  const write: typeof api.write = async (...args) => { await api.write(...args); throw Error("timeout"); };
  assert.equal(await mirrorSearchProfile(8, contact, profile([a]), true, { ...api, write }), "verified");
  assert.deepEqual(ops, ["PATCH", "GET"]);
});

test("unexpected contact, missing profile and lost preferences fail closed", async () => {
  const { api, contact, ops } = setup();
  await assert.rejects(mirrorSearchProfile(9, contact, profile(), true, api), /Unexpected/);
  assert.deepEqual(ops, []);
  const after = profile([b]);
  for (const value of [null, { ...contact, id: 7 }, contact,
    { ...contact, zoekerData: JSON.stringify({ realworks: after }) }]) {
    const { api, ops } = setup();
    await assert.rejects(mirrorSearchProfile(8, contact, after, true, {
      ...api, read: async id => { await api.read(id); return value; },
    }), /readback/);
    assert.deepEqual(ops, ["PATCH", "GET"]);
  }
});

test("flag mismatch after a verified content update signals review without retransmission", async () => {
  const { api, contact, ops } = setup();
  const read = async (id: number) => ({...await api.read(id), contactTypeZoeker: "0"});
  assert.equal(await mirrorSearchProfile(8, contact, profile([b]), true, { ...api, read }), "flag_mismatch");
  assert.deepEqual(ops, ["PATCH", "GET"]);
});

test("Mautic mapping keeps false distinct from missing", () => {
  for (const flag of [0, 1, true, false, null]) {
    const card = mapMauticContactFull({ id: 8, fields: { all: { contact_type_zoeker: flag } } });
    assert.equal(card.contactTypeZoeker, flag === null ? null : String(flag));
  }
});
