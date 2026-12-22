import type { Call, CallNote } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { digest } from "./spraak";
import { pairedRows, pairPrefix } from "./spraakPair";

const automaticAuthor = "Umbrel · 201";
const realContact = "PBX 201 · eigen centrale";
const automaticFilter = {
  createdBy: automaticAuthor,
  id: { startsWith: "pbxspraak-", endsWith: "-note" },
  NOT: { note: { startsWith: "Systeemproef" } },
};
const sourceFields = {
  id: true, callId: true, direction: true, callerNumber: true, destinationNumber: true,
  status: true, reason: true, timestamp: true, updatedAt: true, destinationUser: true, contactName: true,
} as const;

export async function speechAccess(userId: string | undefined, telephoneView: boolean) {
  const ownerId = process.env.WEBPHONE_USER_ID;
  if (!ownerId || !userId || (!telephoneView && userId !== ownerId)) return { owner: null, shared: null };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { active: true, role: true } });
  if (!user?.active) return { owner: null, shared: null };
  const ownerKey = "pbx-owner-" + digest(ownerId);
  return {
    owner: userId === ownerId ? ownerKey : null,
    shared: telephoneView && ["manager", "makelaar", "binnendienst", "makelaar & taxateur"].includes(user.role.toLowerCase()) ? ownerKey : null,
  };
}

type Source = Pick<Call, keyof typeof sourceFields>;
type Note = Pick<CallNote, "id" | "note" | "createdAt" | "createdBy">;
type LinkedSpeech = Source & { _count: { notes: number } };
export function isRealSpeech(call: Source, owner: string) {
  return /^pbxspraak-[a-f0-9]{32}$/.test(call.id) && call.id === call.callId &&
    call.destinationUser === owner && call.contactName === realContact &&
    call.status === "ended" && call.reason === "pbx-201" &&
    ((call.direction === "inbound" && call.destinationNumber === "201" && call.callerNumber !== "Proef") ||
      (call.direction === "outbound" && call.callerNumber === "201" && call.destinationNumber !== "Proef"));
}

function isAutomatic(note: Note, callId: string) {
  return note.id === callId + "-note" && note.createdBy === automaticAuthor && !note.note.startsWith("Systeemproef");
}

function asAutomaticNote(note: Note) {
  return {
    createdAt: note.createdAt,
    note: note.note.replace(/^Privéconcept(?=\s+·)/, "Automatisch concept"),
  };
}

export async function automaticNote(call: Source, owner: string) {
  if (!isRealSpeech(call, owner)) return null;
  const note = await prisma.callNote.findFirst({
    where: { callId: call.id, id: call.id + "-note", createdBy: automaticAuthor },
    select: { id: true, note: true, createdAt: true, createdBy: true },
  });
  return note && isAutomatic(note, call.id) ? asAutomaticNote(note) : null;
}

export async function automaticSpeechIds(owner: string) {
  const rows = await prisma.call.findMany({
    where: {
      id: { startsWith: "pbxspraak-" }, destinationUser: owner, contactName: realContact,
      reason: "pbx-201", status: "ended", notes: { some: automaticFilter },
    },
    select: { ...sourceFields, notes: { where: automaticFilter, select: { id: true } } },
  });
  return new Set(rows.filter(row => isRealSpeech(row, owner) &&
    row.notes.some(note => note.id === row.id + "-note")).map(row => row.id));
}

export async function speechLinks(owner: string, voysId?: string): Promise<Map<string, LinkedSpeech>> {
  const select = { id: true, callId: true } as const;
  const target = voysId && await prisma.pbxEvent.findUnique({ where: { id: pairPrefix + voysId }, select });
  if (voysId && !target) return new Map();
  const links = await prisma.pbxEvent.findMany({
    where: { id: { startsWith: pairPrefix }, ...(target ? { callId: target.callId } : {}) },
    select,
  });
  if (!links.length) return new Map();
  const rows = await prisma.call.findMany({
    where: { id: { in: links.flatMap(link => [link.id.slice(pairPrefix.length), link.callId]) } },
    select: { ...sourceFields, _count: { select: { notes: true } } },
  });
  const byId = new Map(rows.map(row => [row.id, row]));
  return new Map([...pairedRows(links, rows, owner)].map(([id, pbx]) => [id, byId.get(pbx.id)!]));
}
