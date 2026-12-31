import assert from "node:assert/strict";
import { test } from "node:test";
import { minute, type Visit, type StoreRow } from "./core";
import {
  callStart,
  nextSlot,
  currentAppointments,
  dossierCode,
  snapshot,
  viewerName,
} from "./live";
const now = 1800000000000;
const point = { t: now, lat: 51, lon: 4, accuracy: 10 };
const track = {
  id: "proef",
  start: now - 7200000,
  limit: now + 7200000,
  points: [point],
};
const visit: Visit = {
  name: "Bezichtiging (planner)",
  project: "privé",
  address: "Test 1",
  external: true,
  id: "1",
  pin: point,
  start: now - minute,
  end: now + 12 * minute,
};
const rec = (kind: string, payload: object): StoreRow => ({
  kind,
  payload,
  ref: kind,
});
const mac = rec("mac", {
  at: now - 1000,
  work: "Administratie",
  project: "test-dossier",
});
const pbx = (active = "", at = now) =>
  rec("pbx", { active, at, until: now + 20 * minute });
const trip = {
  ...track,
  points: [{ ...point, t: now - 30000, lat: 51.003 }, point],
};
test("Persoonlijke lijn heeft voorrang, verlopen belstatus verdwijnt", () => {
  const c = snapshot(now, trip, [visit], [pbx("persoonlijk")], 0);
  assert.equal(c.mode, "call");
  assert.equal(c.validUntil, now + 30000);
  assert.equal(
    snapshot(now, trip, [], [pbx("persoonlijk", now - 16000)], 0).mode,
    "travel",
  );
});
test("Aankomst met resterende geplande tijd en na vertrek geen bezichtiging", () => {
  assert.equal(snapshot(now, trip, [visit], [], 0).mode, "appointment");
  const c = snapshot(now, track, [visit], [mac], 0, "VERKOOP");
  assert.equal(c.mode, "appointment");
  assert.equal(c.kind, "viewing");
  assert.equal(c.until, visit.end);
  assert.equal(
    snapshot(now, track, [{ ...visit, pin: undefined }], [], 0).mode,
    "plan",
  );
  assert.equal(
    snapshot(now, track, [{ ...visit, pin: { ...point, lat: 52 } }], [], 0)
      .mode,
    "work",
  );
  assert.equal(snapshot(visit.end, track, [visit], [], 0).mode, "work");
  assert.equal(snapshot(now, track, [visit, visit], [], 0).mode, "work");
});
test("Focus alleen bevestigd, met een korte code en zonder klantgegevens", () => {
  const c = snapshot(
    now,
    track,
    [],
    [mac, pbx(), rec("alert", { message: "Privé", seen: false })],
    now + minute,
    "TAXATIE",
  );
  assert.equal(c.mode, "focus");
  assert.equal(c.kind, "valuation");
  assert.equal(c.until, now + minute);
  assert.equal(c.code, dossierCode("test-dossier"));
  assert.equal(c.alerts, 1);
  assert.doesNotMatch(JSON.stringify(c), /Privé|test-dossier|lat|lon|Test 1/);
  assert.equal(
    snapshot(now, track, [], [mac], now + minute, "VERKOOP").mode,
    "desk",
  );
  assert.equal(snapshot(now, track, [], [pbx()], now + minute).mode, "focus");
});
test("Stop, een oude Mac-meting en een eerder segment wissen het dossier", () => {
  assert.equal(
    snapshot(
      now,
      track,
      [],
      [mac, rec("mac", { at: now, work: "Stop", project: "" })],
      0,
      "TAXATIE",
    ).mode,
    "work",
  );
  assert.equal(snapshot(now + 6 * minute, track, [], [mac], 0).mode, "work");
  assert.equal(
    snapshot(now, { ...track, start: now }, [], [mac], 0).mode,
    "work",
  );
});

test("Kijker komt uitsluitend uit de gekoppelde afspraak, ook bij opeenvolgende bezichtigingen", () => {
  const a = {
    contactNaam: "Éva van 't Hof",
    mauticContactId: 123,
    enrichmentStatus: "ok",
    project: { type: "VERKOOP", mauticContactId: 99, contacts: [] },
    lead: null,
    appointmentConfirmations: [],
  };
  assert.equal(viewerName(a, false), a.contactNaam);
  assert.equal(
    viewerName(
      {
        ...a,
        contactNaam: null,
        lead: { naam: "J. Proef", mauticContactId: "123" },
      },
      false,
    ),
    "J. Proef",
  );
  assert.equal(viewerName(a, true), null);
  for (const other of [
    { mauticContactId: null },
    { contactNaam: "proef@example.org" },
    { contactNaam: "06 00000000" },
    { contactNaam: "Onbekend" },
    { enrichmentStatus: "needs_review" },
    { enrichmentStatus: "no_contact" },
    { lead: { naam: "Ander", mauticContactId: "124" } },
    { project: { ...a.project, mauticContactId: 123 } },
    { project: { ...a.project, contacts: [{ mauticContactId: 123 }] } },
    {
      appointmentConfirmations: [
        { status: "cancel_requested", mauticContactId: 123 },
      ],
    },
  ])
    assert.equal(viewerName({ ...a, ...other }, false), null);
  const next = { ...visit, start: visit.end, end: visit.end + 30 * minute };
  assert.equal(
    snapshot(visit.end, track, [visit, next], [], 0).until,
    next.end,
  );
});

test("Tweede bezichtiging zonder huisnummer blijft meetellen bij naamcontrole", () => {
  const second = {
    ...visit,
    id: "2",
    external: false,
    address: "",
    pin: undefined,
  };
  assert.equal(currentAppointments([visit, second], now).length, 2);
  assert.equal(snapshot(now, track, [second], [], 0).mode, "plan");
  assert.equal(
    currentAppointments(
      [visit, { ...second, name: "Bezichtigingsblok (planner)" }],
      now,
    ).length,
    1,
  );
});

test("Eerstvolgende afspraak over de daggrens, zonder vrije tekst of planningsblok", () => {
  const event = (agtype: string, delay: number) => ({
    agtype,
    agbegin: new Date(now + delay),
    agend: new Date(now + delay + minute),
    contactNaam: "Niet doorgeven",
    aglocation: "Proefadres 1",
  });
  const upcoming = event("Bezichtiging (planner)", 26 * 60 * minute);
  const rows = [
    event("Verkoopgesprek", 27 * 60 * minute),
    event("Taxatie", 0),
    event("Bezichtigingsblok (planner)", minute),
    event(" Ter info", 2 * minute),
    { ...event("Inspectie", 3 * minute), agend: new Date(now) },
    upcoming,
  ];
  assert.deepEqual(nextSlot(rows, now), {
    start: +upcoming.agbegin,
    kind: "viewing",
  });
  assert.deepEqual(
    nextSlot([...rows, event("Taxatie", 26 * 60 * minute)], now),
    { start: +upcoming.agbegin, kind: "multiple" },
  );
  assert.deepEqual(
    nextSlot(
      [event("Privé", minute), event("sensitive subject", 2 * minute)],
      now,
    ),
    { start: now + 2 * minute, kind: "meeting" },
  );
  assert.equal(nextSlot(rows, now + 27 * 60 * minute), null);
  assert.equal(nextSlot([], now), null);
});

test("De gesprekstimer blijft doorlopen en begint opnieuw bij een nieuwe oproep of onderbreking", () => {
  const first = { at: now, active: "one", since: now - 30000 };
  const pulse = { at: now + 4000, active: "one" };
  assert.equal(callStart(first, pulse), now - 30000);
  assert.equal(callStart(undefined, pulse), pulse.at);
  assert.equal(callStart(first, { ...pulse, active: "two" }), pulse.at);
  assert.equal(callStart(first, { ...pulse, active: "" }), 0);
  assert.equal(callStart(first, { ...pulse, at: now + 15000 }), now + 15000);
  const card = snapshot(now, track, [], [rec("pbx", first)], 0);
  assert.equal("since" in card && card.since, now - 30000);
  assert.doesNotMatch(JSON.stringify(card), /one/);
});
