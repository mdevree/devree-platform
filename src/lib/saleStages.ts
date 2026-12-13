import type { Prisma } from "@prisma/client";
import { logChange } from "./office/audit";

export type SaleTarget = "ACTIEF" | "ONDER_BOD" | "VERKOCHT_OV" | "VERKOCHT";
export function saleTarget(label: string | null | undefined): SaleTarget | null {
  switch (label?.trim().toLowerCase().replace(/\s+/gu, " ")) {
    case "beschikbaar": return "ACTIEF";
    case "onder bod": return "ONDER_BOD";
    case "verkocht o.v.":
    case "verkocht o.v":
    case "verkocht onder voorbehoud": return "VERKOCHT_OV";
    case "verkocht": return "VERKOCHT";
    default: return null;
  }
}

// Never infer signing, handover, administrative closure, or a return to market.
export function mayAdvance(from: string | null, to: string) {
  switch (to) {
    case "ACTIEF": return from === "OTD_ONDERTEKEND";
    case "ONDER_BOD": return ["OTD_ONDERTEKEND","ACTIEF","LIVE_FUNDA"].includes(from ?? "");
    case "VERKOCHT_OV": return ["OTD_ONDERTEKEND","ACTIEF","LIVE_FUNDA","ONDER_BOD","KOOPAKTE"].includes(from ?? "");
    case "VERKOCHT": return ["OTD_ONDERTEKEND","ACTIEF","LIVE_FUNDA","ONDER_BOD","KOOPAKTE","VERKOCHT_OV"].includes(from ?? "");
    default: return false;
  }
}

export const managedSaleStage = (s?: string | null) =>
  s === "VERKOCHT" || s === "VERKOCHT_OV" || s === "ONDER_BOD";

// Lock the project after the comparison and recheck the version under READ COMMITTED
// before checking proposals so an acceptance cannot race a stage change.
export async function applySaleStage(tx: Prisma.TransactionClient, id: string, expectedVersion: Date,
  target: SaleTarget, source: string, sourceAt: Date, now: Date, preview = false): Promise<boolean> {
  if (!(sourceAt <= now) || !source || source.length > 180) return false;
  if (!preview) await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  const p = await tx.project.findUnique({ where: { id }, select: {
    id: true, type: true, status: true, projectStatus: true, cancelledAt: true, createdAt: true, updatedAt: true,
    realworksId: true, realworksSystemId: true, realworksProjectSystemId: true,
  } });
  if (!p || p.type !== "VERKOOP" || p.cancelledAt || !["lead","actief"].includes(p.status) ||
    !mayAdvance(p.projectStatus, target) || +p.updatedAt !== +expectedVersion || sourceAt < p.createdAt ||
    !p.realworksId || !/^SE\d{4,8}$/.test(p.realworksId) || !p.realworksSystemId || !/^[1-9]\d+$/.test(p.realworksSystemId)) return false;
  const duplicate = await tx.project.findFirst({ where: { id: { not: id }, type: "VERKOOP", OR: [
    { realworksId: p.realworksId }, { realworksSystemId: p.realworksSystemId }, { realworksId: p.realworksSystemId },
    ...(p.realworksProjectSystemId ? [{ realworksProjectSystemId: p.realworksProjectSystemId }] : []),
  ] }, select: { id: true } });
  if (duplicate) return false;
  const open = await tx.projectProposal.findFirst({ where: { projectId: id, OR: [
    { status: "ACCEPTING" },
    { status: "OPEN", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
  ] }, select: { id: true } });
  if (open) return false;
  // A later edit to an advertisement (e.g. new photos) does not invalidate
  // a staff correction. Never re-apply the phase they explicitly left.
  const manual = await tx.officeChange.findMany({ where: {
    domain: "project", recordId: id, actor: { not: "system:verkoopstatus" },
  }, select: { createdAt: true, changes: true } });
  if (manual.some(entry => entry.createdAt >= sourceAt ||
    (entry.changes as { projectStatus?: { van?: unknown } } | null)?.projectStatus?.van === target)) return false;
  if (preview) return true;
  const after = await tx.project.update({
    where: { id, updatedAt: expectedVersion, projectStatus: p.projectStatus, cancelledAt: null },
    data: { projectStatus: target, status: "actief" },
    select: { projectStatus: true, status: true },
  });
  await logChange(tx, "project", id, "system:verkoopstatus", "Verkoopfase gesynchroniseerd",
    { projectStatus: p.projectStatus, status: p.status }, after, source);
  return true;
}
