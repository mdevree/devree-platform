import type { Call } from "@prisma/client";

// Reserved namespace. Reception event IDs cannot contain a slash.
export const pairPrefix = "spraak/201/v1/";
export const endPrefix = "spraak/einde/v1/";
type Row = Pick<Call, "id" | "callId" | "direction" | "callerNumber" | "destinationNumber" | "reason" | "status" | "timestamp" | "updatedAt">;
function nl(s: string) {
  const match = /^(?:0|0031|\+31)([1-9]\d{8})$/.exec(s.replace(/[ ()-]/g, ""));
  return match?.[1] ?? null;
}
function peer(c: Row) {
  return nl(c.direction === "outbound" ? c.destinationNumber : c.callerNumber);
}
function compatible(pbx: Row, r: Row) {
  const office = nl(r.direction === "outbound" ? r.callerNumber : r.destinationNumber);
  const ahead = pbx.timestamp.getTime() - r.timestamp.getTime();
  return pbx.id === pbx.callId && pbx.id.startsWith("pbxspraak-") &&
    pbx.reason === "pbx-201" && pbx.status === "ended" &&
    (pbx.direction === "outbound" ? pbx.callerNumber : pbx.destinationNumber) === "201" &&
    r.direction === pbx.direction && peer(pbx) !== null && peer(pbx) === peer(r) &&
    !!office && ["181611919","103076134"].includes(office) &&
    r.status === "ended" && ["completed","answered"].includes(r.reason || "") &&
    !r.id.startsWith("pbxspraak-") && /^[a-zA-Z0-9_-]{1,100}$/.test(r.id) &&
    ahead >= -2000 && ahead <= 45000;
}

export function findPair(pbx: Row, end: number, rows: Row[], events: {callId:string,createdAt:Date}[]) {
  const start = pbx.timestamp.getTime();
  const remote = peer(pbx);
  if (!remote || pbx.reason !== "pbx-201" || pbx.status !== "ended" ||
      !["inbound", "outbound"].includes(pbx.direction) ||
      !Number.isSafeInteger(end) || end - start < 10000) return null;
  const nearby = rows.filter(r => r.id !== pbx.id && r.direction === pbx.direction &&
    peer(r) === remote && Math.abs(start - r.timestamp.getTime()) <= 90000);
  const eligible = nearby.filter(r => compatible(pbx,r));
  if (eligible.length !== 1) return null;
  const r = eligible[0];
  for (const other of nearby) {
    if (other === r) continue;
    // A previous completed Voys call cannot be this call when its terminal
    // webhook predates both starts and it lies outside the start tolerance.
    const prior = events.filter(e => e.callId === other.id);
    if (other.id.startsWith("pbxspraak-") || other.callId === r.callId ||
        other.status !== "ended" || !["completed","answered"].includes(other.reason || "") ||
        start - +other.timestamp <= 45000 || prior.length !== 1 ||
        !(+prior[0].createdAt >= +other.timestamp &&
          +prior[0].createdAt < Math.min(start,+r.timestamp)-4000)) return null;
  }
  const finished = events.filter(e=>e.callId===r.id);
  if (!compatible(pbx,r) || finished.length!==1 ||
      !(Math.abs(finished[0].createdAt.getTime()-end)<=4000)) return null;
  return r.id;
}

export function pairedRows(links: {id:string,callId:string}[], rows: (Row & {
  destinationUser: string|null, _count: {notes:number}
})[], owner: string) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const attached = new Map<string,{id:string,notes:number}>();
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  for (const link of links) {
    if (seen.has(link.callId)) ambiguous.add(link.callId);
    seen.add(link.callId);
  }
  for (const link of links) {
    if (!link.id.startsWith(pairPrefix)) continue;
    const voys = byId.get(link.id.slice(pairPrefix.length));
    const pbx = byId.get(link.callId);
    if (!pbx || !voys || pbx.destinationUser !== owner || ambiguous.has(link.callId) ||
        !compatible(pbx,voys)) continue;
    attached.set(voys.id,{id:pbx.id,notes:pbx._count.notes});
  }
  return attached;
}
