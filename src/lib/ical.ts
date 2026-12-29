export const feedKey = "agenda.ical.756270";
export const maxAge = 30 * 60;
export type Slot = [number, number, number];
export type Snapshot = { at: number; slots: Slot[] };

export function parseFeed(value: unknown, now: number): Snapshot | null {
  if (!value || typeof value !== "object") return null;
  const { at, slots } = value as Snapshot;
  if (
    !Number.isSafeInteger(at) ||
    at < now - 180 ||
    at > now + 30 ||
    !Array.isArray(slots) ||
    !slots.length ||
    slots.length > 5000
  )
    return null;
  const ids = new Set<number>();
  const cleaned: Slot[] = [];
  for (const row of slots) {
    if (
      !Array.isArray(row) ||
      row.length !== 3 ||
      !row.every(Number.isSafeInteger)
    )
      return null;
    const [id, start, end] = row;
    if (
      id < 1 ||
      id > 2147483647 ||
      ids.has(id) ||
      end <= start ||
      start < at - 370 * 86400 ||
      end > at + 370 * 86400
    )
      return null;
    ids.add(id);
    cleaned.push([id, start, end]);
  }
  return { at, slots: cleaned.sort((a, b) => a[1] - b[1] || a[0] - b[0]) };
}

export function accepts(previous: Snapshot | null, next: Snapshot) {
  if (!previous) return true;
  const ids = new Set(next.slots.map((s) => s[0]));
  return (
    next.at > previous.at &&
    previous.slots.filter((s) => ids.has(s[0])).length >=
      previous.slots.length * 0.8
  );
}

export type OfficeSlot = {
  systemid: number;
  agbegin: Date | null;
  agend: Date | null;
  agstatus: string | null;
  agtype: string | null;
  aginactive: number | null;
  employeeEmployeeid: number | null;
  hasRelation: number;
  mauticContactId: number | null;
  candidate: number | null;
  blocked: number;
};
export function compareSlot(
  [id, start, end]: Slot,
  row: OfficeSlot | undefined,
  fresh: boolean,
) {
  const item = {
    id,
    start,
    end,
    kind: row?.agtype ?? "",
    status: row?.agstatus ?? "",
    contact: null as number | null,
  };
  if (!fresh) return { ...item, reason: "Verouderd" };
  if (!row) return { ...item, reason: "Alleen iCal" };
  if (
    row.systemid !== id ||
    row.employeeEmployeeid !== 756270 ||
    row.aginactive !== 0 ||
    row.agbegin?.getTime() !== start * 1000 ||
    row.agend?.getTime() !== end * 1000
  )
    return { ...item, reason: "Afwijkende afspraak" };
  if (row.agstatus !== "Definitief") return { ...item, reason: "Voorlopig" };
  if (!row.hasRelation && !row.mauticContactId)
    return { ...item, reason: "Geen relatie" };
  if (
    row.blocked ||
    !row.candidate ||
    (row.mauticContactId !== null && row.mauticContactId !== row.candidate)
  )
    return { ...item, reason: "Relatie controleren" };
  return {
    ...item,
    contact: row.candidate,
    reason: row.mauticContactId ? "Bestaand" : "Aanvullend",
  };
}
