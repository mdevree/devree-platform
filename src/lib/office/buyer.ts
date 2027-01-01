import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { DAY } from "./moveRules";

export const bought = "Gekocht via kantoor";
export const roleReason =
  "Realworks vermeldt een koper bij een eigen woning. Controleer de koppeling en koopstatus. Geen algemene zoekopvolging.";
export const ambiguousReason =
  "De koperscode komt op meer relatiekaarten voor. Controleer de identiteit vóór opvolging.";
export const buyerReason =
  "Aankoop via ons kantoor bevestigd. Deze zoekopvolging vervalt. Dossierafspraken blijven staan.";
export const signingReason =
  "Er is een tekenafspraak voor een koper. Controleer de rol en de uitkomst voordat je de zoektocht opvolgt.";
type Mark = { contactId: number; at: Date; kind: string };

// The office can restart a search explicitly. A sync, a viewing, a different
// enquiry or an anonymous accepted bid cannot undo a confirmed purchase.
export function buyerBlocks(rows: Mark[], now: Date) {
  const restart = new Map<number, number>();
  for (const r of rows)
    if (r.kind === "resume")
      restart.set(r.contactId, Math.max(restart.get(r.contactId) ?? 0, +r.at));
  const latest = new Map<number, Mark>();
  const priority = (k: string) =>
    k === "confirmed" ? 2 : k === "resume" ? 0 : 1;
  for (const row of rows) {
    if (
      !row.contactId ||
      !["confirmed", "signing", "resume", "linked", "ambiguous"].includes(
        row.kind,
      )
    )
      continue;
    if (row.kind === "resume" || (restart.get(row.contactId) ?? 0) > +row.at)
      continue;
    if (+row.at > +now + 60000) continue;
    const prev = latest.get(row.contactId);
    if (
      !prev ||
      priority(row.kind) > priority(prev.kind) ||
      (priority(row.kind) === priority(prev.kind) && row.at > prev.at)
    )
      latest.set(row.contactId, row);
  }
  const blocks = new Map<number, string>();
  for (const [id, r] of latest)
    if (r.kind !== "resume")
      blocks.set(
        id,
        r.kind === "confirmed"
          ? buyerReason
          : r.kind === "linked"
            ? roleReason
            : r.kind === "ambiguous"
              ? ambiguousReason
              : signingReason,
      );
  return blocks;
}

// Read only role-specific evidence. Never match on name, property or price alone.
// Reuse the version log even after a later intake has reused the same Move case.
export async function purchaseChecks(
  ids: number[],
  now = new Date(),
  db: Pick<typeof prisma, "$queryRaw"> = prisma,
) {
  const unique = [
    ...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
  ];
  if (!unique.length) return new Map<number, string>();
  const rows = await db.$queryRaw<Mark[]>`
    SELECT m.contactId, h.createdAt AS \`at\`,
           IF(h.action='zoektocht hervat','resume','confirmed') AS kind
    FROM move_cases m JOIN move_changes h ON h.caseId=m.id
    WHERE m.contactId IN (${Prisma.join(unique)})
      AND JSON_UNQUOTE(JSON_EXTRACT(h.snapshot,'$.contactId'))=CAST(m.contactId AS CHAR)
      AND (h.action='zoektocht hervat' OR
        (h.action='overslaan' AND JSON_UNQUOTE(JSON_EXTRACT(h.snapshot,'$.state'))='gesloten' AND (
          JSON_UNQUOTE(JSON_EXTRACT(h.snapshot,'$.outcome'))=${bought}
          OR (h.actor LIKE 'Codex namens %' AND JSON_UNQUOTE(JSON_EXTRACT(h.snapshot,'$.reason'))
              LIKE '% bevestigt op % dat deze relatie % via ons heeft gekocht. Zoekmelding daarom afgesloten.'))))
    UNION ALL
    SELECT pc.mauticContactId,pc.addedAt,'confirmed'
    FROM project_contacts pc JOIN projects p ON p.id=pc.projectId
    WHERE pc.mauticContactId IN (${Prisma.join(unique)}) AND pc.role='koper'
      AND p.type='VERKOOP' AND p.cancelledAt IS NULL AND p.projectStatus IN ('VERKOCHT_OV','VERKOCHT','GEPASSEERD','AFGEROND')
    UNION ALL
    SELECT CAST(i.contact_id AS SIGNED),MIN(e.capturedAt),
      IF(i.unique_code=0,'ambiguous','linked')
    FROM realworks_sync_events e
    JOIN projects p ON p.id=JSON_UNQUOTE(JSON_EXTRACT(e.payload,'$.projectId'))
      AND p.realworksSystemId=e.systemid AND p.realworksId=JSON_UNQUOTE(JSON_EXTRACT(e.payload,'$.code'))
    JOIN dv_sale_buyer_identity i ON i.contact_id IN (${Prisma.join(unique)})
      AND JSON_CONTAINS(e.payload,JSON_QUOTE(i.code_key),'$.keys')
    WHERE e.eventType='sale.buyer.v1' AND e.source='realworks_browserext' AND e.status='processed'
      AND e.capturedAt IS NOT NULL AND p.type='VERKOOP' AND p.cancelledAt IS NULL
      AND COALESCE(p.projectStatus,'')<>'GEANNULEERD'
      AND NOT (p.mauticContactId <=> i.contact_id)
      AND NOT EXISTS (SELECT 1 FROM project_contacts pc WHERE pc.projectId=p.id
        AND pc.mauticContactId=i.contact_id AND pc.role<>'koper')
    GROUP BY i.contact_id,i.unique_code,p.id
    UNION ALL
    SELECT a.mauticContactId,a.createdAt,'signing' FROM agenda_afspraken a
    WHERE a.mauticContactId IN (${Prisma.join(unique)}) AND a.agtype='Tekenen koper(s)'
      AND a.agstatus='Definitief' AND COALESCE(a.aginactive,0)=0
      AND a.agbegin>=${new Date(+now - 180 * DAY)}
    `;
  return buyerBlocks(
    rows.map((r) => ({ ...r, contactId: Number(r.contactId) })),
    now,
  );
}
