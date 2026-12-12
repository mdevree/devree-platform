type DraftRequest = (url: string, options: RequestInit) => Promise<unknown>;
type Draft = { id: string; body: string; status: string; updatedAt: string };
export async function saveEditedFollowUpDraft(
  request: DraftRequest,
  d: Draft,
  body: string,
  status: "draft" | "approved",
) {
  if (!body.trim() || !d.updatedAt)
    throw Error("Controleer de tekst en versie.");
  return request("/api/ai/follow-up-drafts/" + d.id, {
    method: "PATCH",
    body: JSON.stringify({ body, status, version: d.updatedAt }),
  });
}
export async function sendEditedFollowUpDraft(
  request: DraftRequest,
  d: Draft,
  body: string,
) {
  if (
    !body.trim() ||
    body !== d.body ||
    d.status !== "approved" ||
    !d.updatedAt
  )
    throw Error("Keur de actuele versie eerst goed.");
  return request("/api/ai/follow-up-drafts/" + d.id + "/send", {
    method: "POST",
    body: JSON.stringify({ confirm: true, version: d.updatedAt }),
  });
}
