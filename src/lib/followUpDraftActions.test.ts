import { test } from "node:test";
import assert from "node:assert/strict";
import {
  saveEditedFollowUpDraft,
  sendEditedFollowUpDraft,
} from "./followUpDraftActions";
const d = {
  id: "test",
  updatedAt: "2026-01-01T10:00:00Z",
  body: "Tekst",
  status: "draft",
};
test("Aanpassen en goedkeuren doen nooit een verzendverzoek", async () => {
  const calls: string[] = [];
  for (const status of ["draft", "approved"] as const)
    await saveEditedFollowUpDraft(
      async (url, init) => {
        calls.push(url);
        assert.equal(init.method, "PATCH");
        assert.deepEqual(JSON.parse(String(init.body)), {
          body: "Anders",
          status,
          version: d.updatedAt,
        });
      },
      d,
      "Anders",
      status,
    );
  assert.deepEqual(calls, Array(2).fill("/api/ai/follow-up-drafts/test"));
});
test("Verzenden vereist aparte actie op exacte goedgekeurde versie", async () => {
  const never = async () => assert.fail();
  await assert.rejects(
    saveEditedFollowUpDraft(never, d, "  ", "approved"),
    /Controleer/,
  );
  await assert.rejects(sendEditedFollowUpDraft(never, d, d.body), /Keur/);
  const approved = { ...d, status: "approved" };
  for (const text of ["Anders", ""])
    await assert.rejects(
      sendEditedFollowUpDraft(never, approved, text),
      /Keur/,
    );
  await sendEditedFollowUpDraft(
    async (url, init) => {
      assert.match(url, /test\/send$/);
      assert.deepEqual(JSON.parse(String(init.body)), {
        confirm: true,
        version: d.updatedAt,
      });
    },
    approved,
    d.body,
  );
});
