import type { MoveCase } from "@prisma/client";
import { prisma } from "../prisma";
import type { Db } from "./audit";
import { Stale } from "./work";
type Patch = Partial<
  Pick<
    MoveCase,
    | "state"
    | "due"
    | "subject"
    | "body"
    | "feedback"
    | "reason"
    | "until"
    | "contextHash"
    | "notBefore"
    | "viewingSupply"
    | "preferredChannel"
    | "preferredWindow"
    | "preferenceAt"
    | "channelAdvice"
    | "adviceReason"
    | "outcome"
    | "viewingDraftId"
    | "viewingVersion"
  >
>;
export const clean = {
  subject: null,
  body: null,
  feedback: null,
  contextHash: null,
  until: null,
};
export const pending = ["wachten", "schrijven", "controle", "nakijken"];
export async function audit(
  tx: Db,
  c: MoveCase,
  actor: string,
  action: string,
) {
  const { id, version, ...snapshot } = c;
  await tx.moveChange.create({
    data: {
      caseId: id,
      version,
      actor,
      action,
      snapshot: JSON.parse(JSON.stringify({ ...snapshot, notice: undefined })),
    },
  });
}
export async function revise(
  tx: Db,
  c: MoveCase,
  actor: string,
  action: string,
  patch: Patch,
) {
  const touched = await tx.moveCase.updateMany({
    where: { id: c.id, version: c.version, state: c.state },
    data: { ...patch, notice: null, version: { increment: 1 } },
  });
  if (touched.count !== 1) throw new Stale();
  const next = await tx.moveCase.findUniqueOrThrow({ where: { id: c.id } });
  await audit(tx, next, actor, action);
  return next;
}
export function change(
  c: MoveCase,
  actor: string,
  action: string,
  patch: Patch,
) {
  return prisma.$transaction((tx) => revise(tx, c, actor, action, patch));
}
