import { readOptions } from "./rollout";
import { createHash } from "node:crypto";
import type { Db } from "./audit";
import { insertReview, revise } from "./work";
import type { OfficeReview } from "@prisma/client";
function fingerprint(text: string) {
  return createHash("sha256").update(text.trim()).digest("hex");
}
export async function registerQuestion(
  tx: Db,
  p: { id: string; projectId: string },
  remarks: string | null,
) {
  const sourceKey = "voorstel:" + p.id;
  const existing = await tx.officeReview.findUnique({ where: { sourceKey } });
  if (!existing && (!remarks?.trim() || !(await readOptions(tx)).questions))
    return;
  const evidence = fingerprint(remarks || "");
  if (existing?.evidence === evidence) return;
  if (existing)
    return revise(tx, existing, "system", "voorstelreactie gewijzigd", {
      state: "controle",
      evidence,
    });
  return insertReview(
    tx,
    {
      sourceKey,
      kind: "question",
      projectId: p.projectId,
      title: "Vraag of opmerking bij voorstel",
      ownerId: "system",
      body: "",
      state: "open",
      evidence,
    },
    "system",
  );
}
export async function proposalQuestion(tx: Db, r: OfficeReview) {
  if (
    r.kind !== "question" ||
    !r.projectId ||
    !r.sourceKey.startsWith("voorstel:")
  )
    return null;
  const p = await tx.projectProposal.findUnique({
    where: { id: r.sourceKey.slice(9), projectId: r.projectId },
    select: { selectedRemarks: true },
  });
  return p?.selectedRemarks && fingerprint(p.selectedRemarks) === r.evidence
    ? p.selectedRemarks
    : null;
}
