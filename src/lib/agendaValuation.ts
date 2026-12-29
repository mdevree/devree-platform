import type { Prisma } from "@prisma/client";
import { origin, sender } from "./knowledge/registration";
import { valuationMatch } from "./agendaProject";

type Visit = Parameters<typeof valuationMatch>[0] & {
  id: string;
  systemid: number;
  projectId: string | null;
  agend: Date | null;
  agtype: string | null;
};
type Project = Parameters<typeof valuationMatch>[1][number];
const dateNL = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam",
});
export const reviewPrefix = "agenda.ical.tax.";
export function reviewIdentity(a: Visit, projectId: string) {
  return {
    appointment: a.id,
    systemid: a.systemid,
    code: a.agobjcode,
    projectId,
    start: a.agbegin?.getTime(),
    end: a.agend?.getTime(),
    location: a.aglocation,
  };
}

// Eerder nagekeken koppelingen blijven alleen geldig op de ongewijzigde afspraak.
// Een weggehaalde koppeling nooit opnieuw aanbrengen met het oude bewijs.
export async function valuationEvidence(
  tx: Prisma.TransactionClient,
  rows: Visit[],
  projects: Project[],
  conflicts = new Set<number>(),
) {
  const visits = rows.filter(
    (a) => a.agtype === "Taxatie" && /^T[1-9]\d{5}$/.test(a.agobjcode || ""),
  );
  const evidence = new Map<number, string>();
  if (!visits.length) return evidence;
  const codes = visits.map((a) => a.agobjcode!);
  const reports = await tx.knowledgeSource.findMany({
    where: { realworksTaxcode: { in: codes } },
    select: {
      id: true,
      sourceType: true,
      validationStatus: true,
      status: true,
      projectId: true,
      realworksTaxcode: true,
      reportAddress: true,
      reportCity: true,
      reportPostcode: true,
      metadata: true,
    },
  });
  const registeredIds = reports
    .filter((r) => r.validationStatus === "NWWI_REGISTERED")
    .map((r) => r.id);
  const registrations = registeredIds.length
    ? await tx.knowledgeValidationEvent.findMany({
        where: {
          sourceId: { in: registeredIds },
          eventType: "NWWI_REGISTERED",
          matchStatus: "MATCHED",
          matchedBy: origin,
        },
        select: { sourceId: true, archiveId: true },
      })
    : [];
  const originals = registrations.length
    ? await tx.taxatieMailArchive.findMany({
        where: {
          id: {
            in: registrations.flatMap((e) =>
              e.archiveId ? [e.archiveId] : [],
            ),
          },
          fromEmail: sender,
          matchStatus: "matched",
          archiveStatus: "archived",
          matchScore: 100,
        },
        select: { id: true, projectId: true },
      })
    : [];
  const reviews = await tx.appSetting.findMany({
    where: { key: { in: visits.map((a) => reviewPrefix + a.systemid) } },
    select: { key: true, value: true },
  });

  // Ook andere medewerkers, inactieve afspraken en opdrachten buiten de iCal
  // kunnen uitsluiten dat dezelfde taxatie bij precies één project hoort.
  const others = await tx.agendaAfspraak.findMany({
    where: { agtype: "Taxatie" },
    select: {
      systemid: true,
      agobjcode: true,
      aglocation: true,
      agbegin: true,
      projectId: true,
    },
  });
  for (const a of visits) {
    const review = reviews.find((r) => r.key === reviewPrefix + a.systemid);
    if (review) conflicts.add(a.systemid);
    if (!a.agbegin || !a.agend) continue;
    const match = valuationMatch(a, projects, new Set());
    if (!match) continue;
    const p = projects.find((p) => p.id === match.id)!;
    if (
      others.some(
        (b) =>
          b.systemid !== a.systemid &&
          (b.agobjcode === a.agobjcode ||
            b.projectId === p.id ||
            valuationMatch({ ...b, agobjcode: a.agobjcode }, [p], new Set())),
      )
    ) {
      conflicts.add(a.systemid);
      continue;
    }
    if (a.agend.getTime() > Date.now()) continue;
    if (
      a.agbegin < p.createdAt ||
      a.agbegin.getTime() - p.createdAt.getTime() > 30 * 86400000
    )
      continue;
    const r = reports.find((r) => r.realworksTaxcode === a.agobjcode);
    if (review) {
      const v = review.value;
      if (
        a.projectId === p.id &&
        v &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        v.source === "realworks-nwwi" &&
        Object.entries(reviewIdentity(a, p.id)).every(
          ([k, val]) => v[k] === val,
        )
      ) {
        if (!r) {
          evidence.set(a.systemid, review.key);
          conflicts.delete(a.systemid);
          continue;
        }
      } else continue;
    }
    const m = r?.metadata;
    if (
      !r ||
      r.status !== "ACTIVE" ||
      (r.projectId !== null && r.projectId !== p.id) ||
      !m ||
      typeof m !== "object" ||
      Array.isArray(m) ||
      m.inspectionDate !== dateNL.format(a.agbegin)
    )
      continue;
    if (
      !(
        r.sourceType === "VALIDATED_REPORT" &&
        r.validationStatus === "NWWI_VALIDATED"
      ) &&
      !(
        r.sourceType === "REGISTERED_REPORT" &&
        r.validationStatus === "NWWI_REGISTERED" &&
        r.projectId === p.id &&
        m.origin === origin &&
        registrations.some(
          (e) => e.sourceId === r.id && e.archiveId === m.archiveId,
        ) &&
        originals.some((o) => o.id === m.archiveId && o.projectId === p.id)
      )
    )
      continue;
    const parts = r.reportAddress?.split(",");
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^(\d{4}) ([a-z]{2}) /, "$1$2 ");
    if (
      !parts ||
      parts.length !== 2 ||
      norm(parts[1]) !== norm(r.reportPostcode + " " + r.reportCity)
    )
      continue;
    const report = {
      ...p,
      woningAdres: r.reportAddress,
      woningPostcode: r.reportPostcode,
      woningPlaats: r.reportCity,
    };
    if (valuationMatch(a, [report], new Set())) {
      evidence.set(a.systemid, "report:" + r.id);
      conflicts.delete(a.systemid);
    }
  }
  return evidence;
}
