import assert from "node:assert/strict";
import { test } from "node:test";
import { teamDraftInput, teamPhone, TEAM_PURPOSE } from "./whatsappTeamDraft";
import { canEditOfficeFollowup, officeFollowupSummary, type OfficeFollowup } from "./whatsappOfficeFollowup";

test("kantoorconcept gebruikt één internationaal nummer en weigert onduidelijke bestemmingen", () => {
  for (const phone of ["06-1234 5678", "+31 (0)6 12345678", "0031612345678", "31612345678", "612345678"]) {
    assert.equal(teamPhone(phone), "+31612345678");
  }
  assert.equal(teamPhone("+32 470 12 34 56"), "+32470123456");
  for (const phone of ["", "06123", "06123456789", "+310612345678", "+316123456789", "06abc12345678",
    "31612345678@g.us", "31612345678@lid", "0031", "+1234567890123456", "0612345678 / 0687654321", null]) {
    assert.equal(teamPhone(phone), null);
  }
});

test("alleen inhoud en ontvanger komen uit het formulier, nooit status, auteur of afzender", () => {
  const input = { phone: "06 12345678", body: "  Beste klant,\n\nTot morgen!  " };
  assert.deepEqual(teamDraftInput({ ...input, createdBy: "Andere collega", status: "sent", channel: "email",
    purpose: "zoekmelding", links: { authorUserId: "ander" }, send: true }), {
    recipientPhone: "+31612345678", recipientName: null, body: "Beste klant,\n\nTot morgen!",
    conversationId: undefined, contactId: undefined,
  });
  for (const invalid of [{ account: "personal" }, { body: " " }, { body: "a".repeat(10001) }, { contactId: -1 },
    { contactId: "3" }, { contactId: 3, conversationId: "chat" }, { conversationId: "../" }, { name: {} }]) {
    assert.equal(teamDraftInput({ ...input, ...invalid }), null);
  }
});

test("gedeeld kantoorconcept toont de maker en kan tot verzending worden aangepast", () => {
  const draft = { channel: "whatsapp", status: "draft", purpose: TEAM_PURPOSE, createdBy: "Dot" } as OfficeFollowup;
  assert.equal(officeFollowupSummary(draft), "Klaargezet door Dot");
  assert.equal(canEditOfficeFollowup(draft), true);
  assert.equal(canEditOfficeFollowup({ ...draft, sentAt: new Date() }), false);
});
