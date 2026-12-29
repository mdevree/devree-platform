import { valuationEvidence } from "./agendaValuation";
import type { Prisma } from "@prisma/client";
import { compareSlot, maxAge, type OfficeSlot, type Snapshot } from "./ical";
import { uniqueCodes, valuationMatch } from "./agendaProject";

type OfficeRow = OfficeSlot & {
  id: string;
  updatedAt: Date;
  agobjcode: string | null;
  aglocation: string | null;
  projectId: string | null;
};

export async function inspectCalendar(
  tx: Prisma.TransactionClient,
  feed: Snapshot,
  apply = false,
) {
  const now = Date.now() / 1000;
  const fresh = now - feed.at < maxAge;
  const rows = await tx.$queryRaw<OfficeRow[]>`
SELECT a.id,a.updatedAt,a.agobjcode,a.aglocation,a.projectId,a.systemid,a.agbegin,a.agend,a.agstatus,a.agtype,
 CAST(a.aginactive AS SIGNED) aginactive,a.employeeEmployeeid,a.mauticContactId,
 (COALESCE(a.relationRelationid,'')<>'' OR COALESCE(a.agrcode,'')<>'') hasRelation,
 COALESCE(m.contact_id,checked.contact_id) candidate,
 ((proof.id IS NOT NULL AND checked.contact_id IS NULL)
 OR (checked.contact_id IS NOT NULL AND m.contact_id IS NOT NULL AND checked.contact_id<>m.contact_id)
 OR EXISTS (SELECT 1 FROM realworks_sync_quarantine q WHERE q.status='open' AND
     (q.rcode=a.agrcode OR q.systemid=a.relationRelationid OR SHA2(LOWER(TRIM(q.email)),256)=COALESCE(m.email_key,checked.email_key)))
 OR EXISTS (SELECT 1 FROM realworks_searchers s LEFT JOIN app_settings t ON t.\`key\`=CONCAT('rw-link-review:',s.id)
    WHERE (s.relationSystemId=a.relationRelationid OR s.mauticContactId=COALESCE(m.contact_id,checked.contact_id)) AND
      (t.id IS NOT NULL OR s.mauticContactId<>COALESCE(m.contact_id,checked.contact_id) OR s.relationSystemId<>a.relationRelationid))
 OR EXISTS (SELECT 1 FROM office_reviews r WHERE
    (r.contactId=COALESCE(m.contact_id,checked.contact_id) AND r.state='rust') OR (r.appointmentId=a.id AND r.kind IN ('pause','check','wait','promise')))
 OR (a.enrichmentStatus IS NOT NULL AND a.enrichmentStatus NOT IN ('ok','no_project'))
 OR (a.contactEmail IS NOT NULL AND NOT (SHA2(LOWER(TRIM(a.contactEmail)),256)<=>COALESCE(m.email_key,checked.email_key)))
 OR (a.mauticContactId IS NULL AND (a.contactNaam IS NOT NULL OR a.contactTelefoon IS NOT NULL OR a.leadId IS NOT NULL))
 OR COALESCE(a.agtype,'') IN ('','Ter info','Bezichtigingsblok (planner)')) blocked
 FROM agenda_afspraken a LEFT JOIN dv_ical_identity m
   ON m.relation_key=SHA2(CONCAT(a.relationRelationid,'/',a.agrcode),256)
 LEFT JOIN app_settings proof ON proof.\`key\`=CONCAT('agenda.ical.proof.',a.systemid)
 LEFT JOIN dv_agenda_checked checked ON checked.appointment_id=a.id
 WHERE a.employeeEmployeeid=756270 AND (a.systemid IN (SELECT sid FROM JSON_TABLE(${JSON.stringify(feed.slots)}, '$[*]' COLUMNS(sid INT PATH '$[0]')) ids) OR (a.aginactive=0 AND a.agbegin BETWEEN UTC_TIMESTAMP() AND UTC_TIMESTAMP()+INTERVAL 90 DAY))
  `;
  const byId = new Map(
    rows.map((r) => [
      r.systemid,
      {
        ...r,
        aginactive: r.aginactive == null ? null : Number(r.aginactive),
        candidate: r.candidate == null ? null : Number(r.candidate),
        blocked: Number(r.blocked),
        hasRelation: Number(r.hasRelation),
      },
    ]),
  );
  const projects = await tx.project.findMany({
    where: {
      OR: [
        { type: "TAXATIE" },
        {
          realworksId: {
            in: rows.flatMap((r) => (r.agobjcode ? [r.agobjcode] : [])),
          },
        },
      ],
    },
    select: {
      id: true,
      realworksId: true,
      type: true,
      createdAt: true,
      woningAdres: true,
      woningPostcode: true,
      woningPlaats: true,
      cancelledAt: true,
      projectStatus: true,
    },
  });
  const codes = uniqueCodes(projects);
  const valuations = projects.filter(
    (p) =>
      p.type === "TAXATIE" &&
      !p.cancelledAt &&
      p.projectStatus !== "GEANNULEERD",
  );
  const mail = new Map<string, Set<string>>();
  const archives = await tx.taxatieMailArchive.findMany({
    where: {
      projectId: { not: null },
      matchStatus: "matched",
      archiveStatus: "archived",
      subject: { contains: "T2" },
    },
    select: { subject: true, projectId: true },
  });
  for (const message of archives) {
    const matches = message.subject?.match(/\bT[1-9]\d{5}\b/g);
    if (!matches || matches.length !== 1 || !message.projectId) continue;
    const ids = mail.get(matches[0]) ?? new Set<string>();
    ids.add(message.projectId);
    mail.set(matches[0], ids);
  }
  const conflicts = new Set<number>();
  const evidence = await valuationEvidence(
    tx,
    rows,
    projects.filter((p) => p.type === "TAXATIE"),
    conflicts,
  );
  const changes: {
    systemid: number;
    contact?: number;
    project?: string;
    evidence?: string;
  }[] = [];
  const result = [];
  for (const slot of feed.slots) {
    const a = byId.get(slot[0]);
    byId.delete(slot[0]);
    const item = compareSlot(slot, a, fresh);
    let project = "",
      suggestion = false,
      conflict = false;
    if (
      a &&
      fresh &&
      !["Afwijkende afspraak", "Voorlopig"].includes(item.reason)
    ) {
      const code = a.agobjcode;
      const direct = code ? codes.get(code) : undefined;
      const tax =
        code && a.agtype === "Taxatie"
          ? valuationMatch(a, valuations, mail.get(code) ?? new Set())
          : null;
      const proof =
        !direct &&
        tax &&
        !tax.proven &&
        !Array.from(mail.values()).some((ids) => ids.has(tax.id))
          ? evidence.get(a.systemid)
          : undefined;
      const target =
        direct?.id ?? (tax && (tax.proven || proof) ? tax.id : null);
      conflict =
        (conflicts.has(a.systemid) && Boolean(target || a.projectId)) ||
        direct === null ||
        Boolean(
          direct &&
            code &&
            mail.has(code) &&
            (mail.get(code)!.size !== 1 || !mail.get(code)!.has(direct.id)),
        ) ||
        Boolean(direct?.cancelledAt) ||
        Boolean(a.projectId && code && target !== a.projectId) ||
        Boolean(direct && tax && direct.id !== tax.id);
      if (conflict) {
        item.contact = null;
        item.reason = "Project controleren";
      } else {
        suggestion = !!tax && !target && !a.projectId;
        project = a.projectId || target || tax?.id || "";
        // De aparte dagimport beheert kijkers en hun contactgegevens.
        const contact =
          item.contact &&
          !a.mauticContactId &&
          !/bezicht|viewing/i.test(a.agtype || "")
            ? item.contact
            : undefined;
        const link = target && !a.projectId ? target : undefined;
        if (contact || link) {
          if (apply) {
            const saved = await tx.agendaAfspraak.updateMany({
              where: {
                id: a.id,
                systemid: a.systemid,
                updatedAt: a.updatedAt,
                employeeEmployeeid: 756270,
                aginactive: false,
                agstatus: "Definitief",
                agbegin: a.agbegin,
                agend: a.agend,
                projectId: a.projectId,
                agobjcode: code,
                mauticContactId: a.mauticContactId,
              },
              data: { mauticContactId: contact, projectId: link },
            });
            if (saved.count !== 1) throw Error("Afspraak intussen gewijzigd");
          }
          changes.push({
            systemid: a.systemid,
            contact,
            project: link,
            ...(link && proof ? { evidence: proof } : {}),
          });
        }
      }
    }
    result.push({ ...item, project, suggestion, code: a?.agobjcode || "" });
  }
  const missing = [...byId.values()]
    .filter(
      (r) =>
        r.aginactive === 0 && r.agbegin && r.agbegin.getTime() >= now * 1000,
    )
    .map((r) => ({
      id: r.systemid,
      start: r.agbegin!.getTime() / 1000,
      status: r.agstatus,
      kind: r.agtype,
    }));
  if (apply && changes.length) {
    await tx.appSetting.create({
      data: {
        key: "agenda.ical.log." + feed.at,
        value: JSON.parse(JSON.stringify(changes)),
      },
    });
  }
  return { at: feed.at, fresh, result, missing, changes };
}
