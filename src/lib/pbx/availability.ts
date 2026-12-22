import { amsterdamTime, currentConfig, effectiveMode, hours, localParts, type PbxConfig } from "./core";

// Realworks employee, not the shared office (agowner) or the callback assignee.
export const MELVIN_EMPLOYEE = 756270;
export type Slot = {
  employeeEmployeeid: number | null;
  agbegin: Date | null;
  agend: Date | null;
  agstatus: string | null;
  aginactive: boolean | null;
  agtype: string | null;
};
type Interval = [number, number];
export function busyWindows(rows: Slot[]): Interval[] {
  const result: Interval[] = [];
  for (const a of rows) {
    if (a.employeeEmployeeid !== MELVIN_EMPLOYEE || a.aginactive ||
        a.agstatus?.trim().toLowerCase() !== "definitief" ||
        /^ter\s*info(?:rmatie)?\b/i.test(a.agtype?.trim() ?? "")) continue;
    if (!a.agbegin || !a.agend || !(+a.agend > +a.agbegin)) throw new Error("Onvolledige afspraaktijd");
    result.push([+a.agbegin, +a.agend]);
  }
  const merged: Interval[] = [];
  for (const range of result.sort((a,b) => a[0]-b[0])) {
    const last = merged[merged.length-1];
    if (last && last[1] >= range[0]) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
}

// Only short-lived ringing permissions cross to Asterisk. It can decide locally
// at the exact boundary, without calling an API during a phone call.
export function receptionPlan(input: PbxConfig, rows: Slot[] | null, now: Date) {
  const config = currentConfig(input, now);
  const local = localParts(now);
  const span = hours(local.weekday);
  const base = effectiveMode(config, now);
  const solo = Boolean(config.soloDate);
  let calendar: Interval[] | null = null;
  try {
    if (rows) calendar = busyWindows(rows);
  } catch { /* No individual callback permission on calendar failure. */ }
  const busy = solo && calendar ? calendar : [];
  const unavailable = solo && !calendar;
  const active = busy.find(([start,end]) => start <= +now && +now < end);
  const effective = base !== "available" ? base : unavailable ? "unknown" : active ? "busy" : "available";
  const issued = +now;
  const ring: Interval[] = [];
  if (span && !config.closedDates.includes(local.day) && !unavailable) {
    let start = Math.max(issued - 5000, +amsterdamTime(local.day, span[0]), config.awayUntil ? Date.parse(config.awayUntil) : 0);
    const stop = Math.min(issued + 120000, +amsterdamTime(local.day, span[1]));
    for (const [from,to] of busy) {
      if (start >= stop) break;
      if (from > start) ring.push([start, Math.min(from,stop)]);
      start = Math.max(start,to);
    }
    if (start < stop) ring.push([start, stop]);
  }
  // Only 201 may bypass regular hours for a recent return call. The PBX
  // also needs local proof of the previous call and a reachable endpoint.
  const return201: Interval[] = [];
  if (calendar && !config.closedDates.includes(local.day)) {
    let start = Math.max(issued, config.awayUntil ? Date.parse(config.awayUntil) : 0);
    const stop = Math.min(issued+120000, +amsterdamTime(local.day,1440));
    for (const [from,to] of calendar) {
      if (start >= stop) break;
      if (from > start) return201.push([start, Math.min(from,stop)]);
      start = Math.max(start,to);
    }
    if (start < stop) return201.push([start,stop]);
  }
  return { config, effectiveMode: effective, routing: {schema: 1, issued, ring, return201},
    agenda: solo ? {unavailable, blockedUntil: active?.[1] ?? null, blocks:busy.length,
      next: busy.find(([start]) => start > issued)?.[0] ?? null} : null };
}
