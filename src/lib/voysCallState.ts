import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { mauticFetch } from "./mautic";
import { calculateCallPoints } from "./phone";

type IncomingCall = {
  callId: string;
  timestamp: Date;
  status: string;
  reason: string | null;
  direction: string;
  callerNumber: string;
  callerName: string | null;
  destinationNumber: string;
  destinationUser: string | null;
};

const statusOrder: Record<string, number> = { unknown: 0, created: 1, ringing: 2, "in-progress": 3, ended: 4 };

export function keepStoredCall(stored: string, incoming: string): boolean {
  return stored === "ended" || (statusOrder[stored] ?? 0) > (statusOrder[incoming] ?? 0);
}

export async function persistVoysCall(
  input: IncomingCall,
  office: boolean,
  contactId: number | null,
  contactName: string | null,
  projectId: string | null,
  lookupFailed = false,
) {
  const { callId } = input;
  const hash = createHash("sha256").update(callId).digest("hex");
  const key = "voys_points_pending:" + hash;
  const lookupKey = "voys_contact_pending:" + hash;
  const persist = () => prisma.$transaction(async tx => {
    // The unique call row serializes the first delivery as well as later events.
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM calls WHERE callId = ${callId} FOR UPDATE`;
    const current = rows.length
      ? await tx.call.findUniqueOrThrow({ where: { id: rows[0].id }, include: { project: true } })
      : await tx.call.create({ data: { ...input, status: "unknown", reason: null }, include: { project: true } });
    const previousLookup = current.status === "ended" && input.status === "ended"
      ? await tx.appSetting.findUnique({ where: { key: lookupKey } }) : null;
    if (keepStoredCall(current.status, input.status) && (!previousLookup || lookupFailed)) {
      return { call: current, ignored: true, lookupPending: Boolean(previousLookup) };
    }
    const reason = previousLookup ? current.reason : input.reason;
    const owner = lookupFailed ? current.mauticContactId : contactId;
    const endedPoints = input.status === "ended" ? calculateCallPoints(current.direction, reason) : 0;
    const points = office ? current.points : endedPoints;
    const call = await tx.call.update({
      where: { id: current.id },
      data: {
        status: input.status,
        reason,
        points,
        mauticContactId: owner,
        contactName: lookupFailed ? current.contactName : office ? current.contactName ?? contactName : contactName,
        ...(projectId && !current.projectId ? { projectId } : {}),
      },
      include: { project: true },
    });
    // Keep the original terminal event if the CRM is unavailable. A retry may
    // finish the ownership lookup without reopening the call or losing its time.
    if (lookupFailed && input.status === "ended") {
      await tx.appSetting.create({ data: { key: lookupKey, value: { callId } } });
    }
    if (previousLookup) await tx.appSetting.delete({ where: { id: previousLookup.id } });
    if (input.status === "ended" && !lookupFailed && !office && contactId && points > 0) {
      await tx.appSetting.create({ data: { key, value: { contactId, points } } });
    }
    return { call, ignored: false, lookupPending: lookupFailed };
  }, { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 15000 });

  // At READ COMMITTED two first deliveries may both observe an absent row.
  // The unique call ID selects the winner. Retry the rolled-back local work.
  const saved = await persist().catch(error => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) return persist();
    throw error;
  });

  // A lost HTTP acknowledgement leaves the intent in the platform. Mautic
  // checks its own points ledger under lock before applying the same call again.
  if (saved.call.status !== "ended") return saved;
  const pending = await prisma.appSetting.findUnique({ where: { key } });
  if (pending) {
    const value = pending.value as { contactId: number; points: number };
    if (saved.call.mauticContactId !== value.contactId || office) throw Error("Puntentoekenning heeft een andere gespreksrelatie");
    const result = await mauticFetch(`/api/devree/calls/${encodeURIComponent(callId)}/contacts/${value.contactId}/points/${value.points}`, {
      method: "POST", signal: AbortSignal.timeout(15000),
    });
    if (!result.ok || Number((await result.json()).success) !== 1) throw Error("Gesprekspunten nog niet bevestigd");
    await prisma.appSetting.deleteMany({ where: { id: pending.id } });
  }
  return saved;
}
