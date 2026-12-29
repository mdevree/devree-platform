import { guardProjectEdit } from "./projectDuplicates";
import type { Prisma, Project } from "@prisma/client";
import { canRecordVerbalAgreement } from "./projectTypes";
import { managedSaleStage } from "./saleStages";
import { logChange } from "./office/audit";

export const WAITING = "MONDELING_AKKOORD";
export class StageConflict extends Error {}
type Stage = Pick<Project, "type" | "projectStatus" | "updatedAt" | "verbalAgreementAt" | "cancelledAt">;
type Changes = { realworksId?:string|null; type?: string; projectStatus?: string | null; status?: string };


export function checkVerbalStage(current: Stage, change: Changes, version: unknown, now = new Date()) {
  if ((change.projectStatus != null && typeof change.projectStatus !== "string") ||
      (change.status !== undefined && typeof change.status !== "string") ||
      (change.type !== undefined && typeof change.type !== "string")) {
    throw new StageConflict("Ongeldige status of projectsoort.");
  }
  if (change.projectStatus !== undefined && version !== undefined &&
      (typeof version !== "string" || Date.parse(version) !== +current.updatedAt)) {
    throw new StageConflict("Het dossier is gewijzigd. Ververs het en controleer de status opnieuw.");
  }
  const before = current.projectStatus === WAITING;
  const after = change.projectStatus === undefined ? before : change.projectStatus === WAITING;
  if (!before && !after) return null;
  if (current.type !== "VERKOOP" || (change.type !== undefined && change.type !== current.type)) {
    throw new StageConflict("Mondeling akkoord is alleen beschikbaar bij verkoop. Wijzig de projectsoort apart.");
  }
  if (current.cancelledAt || (after && !before && !canRecordVerbalAgreement(current.type, current.projectStatus))) {
    throw new StageConflict("Controleer de fase. Een lopende of getekende opdracht kan niet naar mondeling akkoord.");
  }
  if (before === after) return null;
  if (typeof version !== "string" || Date.parse(version) !== +current.updatedAt) {
    throw new StageConflict("Het dossier is gewijzigd. Ververs het en controleer de status opnieuw.");
  }
  return { verbalAgreementAt: after ? now : null };
}

// Called by both project PATCH handlers. This transition has no outbound effects.
export async function saveProjectFields(tx: Prisma.TransactionClient, id: string, change: Changes,
  version: unknown, actor: string | null) {
  if (change.projectStatus !== undefined || change.type !== undefined)
    await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  const current = await tx.project.findUniqueOrThrow({
    where: { id }, select: { id:true, realworksId:true, type: true, status: true, projectStatus: true, verbalAgreementAt: true, updatedAt: true, cancelledAt: true },
  });
  const stage = checkVerbalStage(current, change, version);
  await guardProjectEdit(tx,current,change);
  const activating=change.projectStatus==="ACTIEF" && (current.projectStatus==="LEAD" || (current.projectStatus===null && current.status==="lead"));
  if(activating) change={...change,status:"actief"};
  const phaseChanged = change.projectStatus !== undefined && change.projectStatus !== current.projectStatus;
  if (managedSaleStage(current.projectStatus) || managedSaleStage(change.projectStatus)) {
    if (current.type !== "VERKOOP" || (change.type !== undefined && change.type !== current.type))
      throw new StageConflict("Wijzig de verkoopfase en projectsoort afzonderlijk.");
    if (change.status !== undefined && change.status !== current.status && !phaseChanged)
      throw new StageConflict("Controleer de actuele verkoopfase.");
    if (phaseChanged && (!version || !actor || actor === "webhook"))
      throw new StageConflict("Wijzig de verkoopfase in het actuele kantoordossier.");
    if (phaseChanged && managedSaleStage(change.projectStatus)) {
      const busy = await tx.projectProposal.findFirst({ where: { projectId: id, OR: [
        { status: "ACCEPTING" },
        { status: "OPEN", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      ] }, select: { id: true } });
      if (busy) throw new StageConflict("Controleer eerst het nog geldige voorstel of de lopende acceptatie.");
    }
  }
  if (stage && (!actor || actor === "webhook")) {
    throw new StageConflict("Wijzig mondeling akkoord in het kantoordossier.");
  }
  if (stage?.verbalAgreementAt) {
    const signed = await tx.projectProposal.findFirst({
      where: { projectId: id, OR: [
        { status: { in: ["ACCEPTING","ACCEPTED"] } }, { acceptedAt: { not: null } },
        { documensoDocumentId: { not: null } }, { documensoEnvelopeId: { not: null } },
        { documensoSigningUrl: { not: null } },
      ] }, select: { id: true },
    });
    if (signed) throw new StageConflict("Er is al een digitaal akkoord of ondertekenverzoek. Controleer het dossier.");
  }
  if (change.type !== undefined && current.type !== change.type) {
    await tx.projectProposal.updateMany({
      where: { projectId: id, status: "OPEN" },
      data: { status: "REVOKED", errorMessage: "Projecttype gewijzigd" },
    });
  }
  const statusChange = change.projectStatus !== undefined || change.status !== undefined || change.type !== undefined;
  const project = await tx.project.update({
    where: { id, ...(statusChange ? { updatedAt: current.updatedAt } : {}),
      ...((change.projectStatus !== undefined || change.status !== undefined) ? { cancelledAt: null } : {}) },
    data: { ...change, ...stage } as Prisma.ProjectUncheckedUpdateInput,
    include: { _count: { select: { tasks: true, calls: true } }, contacts: true },
  });
  if (stage) await logChange(tx, "project", id, actor ?? "kantoor",
    stage.verbalAgreementAt ? "Mondeling akkoord geregistreerd" : "Wachtfase beëindigd", current, project);
  else if (phaseChanged && current.type === "VERKOOP")
    await logChange(tx, "project", id, actor ?? "kantoor", "Verkoopfase gewijzigd", current, project);
  else if (activating)
    await logChange(tx,"project",id,actor ?? "kantoor","Lead geactiveerd",current,project);
  return project;
}

export function stageError(err: unknown) {
  if (err instanceof StageConflict) return err.message;
  if (err && typeof err === "object" && "code" in err && ["P2025", "P2034"].includes(String(err.code))) {
    return "Het dossier is gewijzigd of afgesloten. Ververs het en controleer de status opnieuw.";
  }
  return null;
}
