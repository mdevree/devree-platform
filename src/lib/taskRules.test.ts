import test from "node:test";
import assert from "node:assert/strict";
import {
  isRoutineNotice,
  acceptedAddress,
  canApply,
  externalProof,
  outcomes,
  mailGroup,
  classifyTask,
} from "./taskRules";
import { classifyTaxatieMail } from "./taxatieMail";
const now = new Date("2026-12-12T10:00:00Z");
const before = new Date(+now - 60000);
const task = {
  createdAt: before,
  status: "open",
  timerStartedAt: null,
  manualAt: null,
  evidenceKey: null,
  projectId: "P",
  subjectId: "A",
  taskKind: "payment",
  contactId: 1,
};
const event = {
  type: "invoice.paid",
  sourceId: "receipt-1",
  subjectId: "A",
  projectId: "P",
  contactId: 1,
  occurredAt: now.toISOString(),
};
const finding = externalProof(task, event)!;

test("NWWI bevestiging vereist juiste afzender, object, tekst en postcode", () => {
  const m = {
    subject: "Opdrachtbevestiging - Kerkstraat 4",
    from: "NWWI <test@mailing.nwwi.nl>",
    textHtml:
      "U heeft de opdracht voor het volgende object geaccepteerd:<br>Kerkstraat 4 , 1234 AB Plaats",
  };
  assert.ok(acceptedAddress(m, "Kerkstraat 4", "1234AB"));
  assert.ok(!acceptedAddress(m, "Kerkstraat 4a", "1234AB"));
  assert.ok(!acceptedAddress(m, "Kerkstraat 4", "2345AB"));
  for (const change of [
    { subject: "Verzoek tot acceptatie" },
    { textHtml: "Opdracht nog niet geaccepteerd" },
    { from: "test@nwwi.nl.example" },
  ])
    assert.ok(!acceptedAddress({ ...m, ...change }, "Kerkstraat 4", "1234 AB"));
});
test("Een losse vermelding rondt niets af", () => {
  const signals = classifyTaxatieMail({
    bodyText: "NWWI akte nog niet ontvangen, wacht op factuur",
  }).checklistSignals;
  assert.ok(
    signals.length > 0 && signals.every((x) => x.action === "review_task"),
  );
  assert.equal(mailGroup("Verzoek tot acceptatie"), "urgent");
  assert.equal(classifyTask("Voorbereiden bezichtiging"), null);
});
test("Alleen exacte en volledige uitkomsten per taak", () => {
  for (const [taskKind, type] of Object.entries(outcomes)) {
    assert.equal(
      externalProof({ ...task, taskKind }, { ...event, type })?.next,
      "afgerond",
    );
  }
  for (const change of [
    { type: "invoice.partial" },
    { type: "pbx.ended" },
    { type: "mail.received" },
    { type: "agenda.cancelled" },
    { subjectId: "B" },
    { projectId: "Q" },
    { contactId: 2 },
    { occurredAt: "ongeldig" },
  ])
    assert.equal(externalProof(task, { ...event, ...change }), null);
  assert.equal(
    externalProof(task, { ...event, type: "payment.waiting_customer" })?.next,
    "wacht_op_klant",
  );
});
test("Geen afsluiting bij timer, oude feiten, dubbele of handmatig heropende taak", () => {
  assert.equal(canApply(task, finding, now), true);
  for (const change of [
    { manualAt: now },
    { manualAt: before, evidenceKey: finding.key },
    { timerStartedAt: before },
    { status: "afgerond" },
    { status: "gearchiveerd" },
    { status: "gebundeld" },
  ])
    assert.ok(!canApply({ ...task, ...change }, finding, now));
  assert.ok(!canApply(task, { ...finding, at: new Date(+before - 10) }, now));
  assert.ok(!canApply(task, { ...finding, at: new Date(+now + 10) }, now));
  assert.ok(!canApply(task, { ...finding, group: "controle" }, now));
});

test("Alleen specifieke meldingen zonder dossier mogen in het taakarchief", () => {
  const notice = {
    fromEmail: '"NWWI" <noreply@mailing.nwwi.nl>',
    subject: " Inlogverificatiecode ",
    matchStatus: "unmatched",
    archiveStatus: "review_needed",
    error: null,
    projectId: null,
  };
  assert.ok(isRoutineNotice(notice));
  for (const change of [
    { matchStatus: "ambiguous" },
    { projectId: "P" },
    { archiveStatus: "failed" },
    { error: "fout" },
    { fromEmail: "noreply@mailing.nwwi.nl.example" },
    { subject: "Re: Inlogverificatiecode" },
    { subject: "Opdrachtbevestiging" },
  ]) {
    assert.ok(!isRoutineNotice({ ...notice, ...change }));
  }
});
