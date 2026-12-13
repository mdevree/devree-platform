import type { Prisma } from "@prisma/client";
export type Db = Prisma.TransactionClient;
type Domain =
  | "project"
  | "verslag"
  | "taak"
  | "concept"
  | "opvolging"
  | "herkomst"
  | "instelling"
  | "meting";
const fields: Record<Domain, string[]> = {
  project: ["projectStatus", "verbalAgreementAt", "status"],
  verslag: [
    "invoer",
    "versie",
    "status",
    "tijdstip",
    "contactId",
    "notitieId",
    "poging",
    "acties",
    "feedback",
  ],
  taak: [
    "title",
    "description",
    "priority",
    "category",
    "dueDate",
    "assigneeId",
    "creatorId",
    "projectId",
    "contactId",
    "sourceKey",
    "taskKind",
    "subjectId",
    "status",
    "completedAt",
    "manualAt",
    "reviewGroup",
    "evidenceKey",
    "explanation",
    "notionPageId",
    "timerStartedAt",
    "totalTimeSpent",
  ],
  concept: [
    "purpose",
    "body",
    "subject",
    "status",
    "recipientName",
    "recipientPhone",
    "recipientEmail",
    "reviewedBy",
    "reviewedAt",
    "sentAt",
    "waMessageId",
    "agendaAfspraakId",
    "projectId",
  ],
  opvolging: [
    "state",
    "title",
    "body",
    "evidence",
    "version",
    "appointmentId",
    "contactId",
    "projectId",
    "taskId",
    "ownerId",
    "kind",
    "sourceKey",
  ],
  herkomst: ["channel", "reason", "evidence", "version"],
  instelling: ["enabled", "mode", "notes", "seller", "questions", "version"],
  meting: [
    "seconds",
    "actions",
    "drafted",
    "outcome",
    "suggested",
    "edited",
    "mode",
  ],
};
export function delta(
  domain: Domain,
  before: object | null,
  after: object | null,
) {
  const values: Record<string, { van: unknown; naar: unknown }> = {};
  for (const key of fields[domain]) {
    const van = before ? (Reflect.get(before, key) ?? null) : null;
    const naar = after ? (Reflect.get(after, key) ?? null) : null;
    if (JSON.stringify(van) !== JSON.stringify(naar))
      values[key] = { van, naar };
  }
  return JSON.parse(JSON.stringify(values)) as Prisma.InputJsonObject;
}
// Call inside the same transaction. Deliberately exclude raw payloads, headers and credentials.
export async function logChange(
  tx: Db,
  domain: Domain,
  recordId: string,
  actor: string,
  action: string,
  before: object | null,
  after: object | null,
  source?: string | null,
) {
  const changes = delta(domain, before, after);
  if (!Object.keys(changes).length) return;
  await tx.officeChange.create({
    data: { domain, recordId, actor, action, source, changes },
  });
}
