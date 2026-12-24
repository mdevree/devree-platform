import { createHash } from "node:crypto";

export function numberKey(value: string) {
  if (typeof value !== "string") return null;
  const n = /^(?:0|0031|[+]?31)([1-9][0-9]{8})$/.exec(
    value.replace(/[ ().-]/g, ""),
  );
  return n ? createHash("sha256").update(n[1]).digest("hex") : null;
}
export function supportedLine(value: string) {
  return (
    typeof value === "string" &&
    /^(?:0|0031|[+]?31)(?:181611919|103076134)$/.test(
      value.replace(/[ ().-]/g, ""),
    )
  );
}
export type Identity = {
  contact_id: number | bigint;
  valid: number | bigint;
  restricted: number | bigint;
};
export function resolveCaller(rows: Identity[], expected?: number | null) {
  if (rows.length !== 1) return rows.length ? "shared" : "unknown";
  const r = rows[0];
  const id = Number(r.contact_id);
  if (
    Number(r.valid) !== 1 ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    (expected !== undefined && expected !== id)
  )
    return "unknown";
  return id;
}
type Meeting = { agbegin: Date | null; agtype: string | null };
export type Evidence = {
  upcoming: Meeting | null;
  previous: Meeting | null;
  searching: boolean;
  restricted: boolean;
  lastMessage: Date | null;
  lastCall: Date | null;
};
const labels = new Map([
  ["Bezichtiging", "Bezichtiging"],
  ["Aankoop bezichtiging", "Aankoopbezichtiging"],
  ["Inspectie", "Inspectie"],
  ["Taxatie", "Taxatie"],
  ["Verkoopgesprek", "Verkoopgesprek"],
]);
const day = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Amsterdam",
});
const time = new Intl.DateTimeFormat("nl-NL", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Amsterdam",
});
export function renderBriefing(e: Evidence) {
  const lines: string[] = [];
  if (e.restricted)
    lines.push("Controleer de contactbeperkingen vóór opvolging.");
  const next = e.upcoming,
    prev = e.previous;
  if (next?.agbegin)
    lines.push(
      (labels.get(next.agtype || "") || "Afspraak") +
        " op " +
        day.format(next.agbegin) +
        " om " +
        time.format(next.agbegin) +
        ".",
    );
  if (e.searching) lines.push("Actief als woningzoekende in Realworks.");
  if (e.lastMessage && (!e.lastCall || e.lastMessage > e.lastCall))
    lines.push("WhatsApp ontvangen op " + day.format(e.lastMessage) + ".");
  else if (e.lastCall)
    lines.push("Vorige beantwoorde oproep op " + day.format(e.lastCall) + ".");
  if (prev?.agbegin)
    lines.push(
      "In de agenda op " +
        day.format(prev.agbegin) +
        ": " +
        (labels.get(prev.agtype || "") || "afspraak").toLowerCase() +
        ".",
    );
  return lines.slice(0, 3);
}
// A short-lived reference for the early notification. Never hold a profile in memory.
export type Ring = {
  callId: string;
  callerNumber: string;
  destinationNumber: string;
  timestamp: string;
};
type Entry = { at: number; ring: Ring | null };
export function makeRegistry() {
  const rows = new Map<string, Entry>();
  function sweep(now: number) {
    for (const [id, r] of rows) if (now - r.at > 90000) rows.delete(id);
  }
  return {
    start(r: Ring, now = Date.now()) {
      sweep(now);
      const t = Date.parse(r.timestamp);
      if (
        !Number.isFinite(t) ||
        Math.abs(now - t) > 30000 ||
        !supportedLine(r.destinationNumber) ||
        !numberKey(r.callerNumber) ||
        rows.has(r.callId) ||
        rows.size >= 300
      )
        return false;
      rows.set(r.callId, { at: now, ring: r });
      return true;
    },
    finish(id: string, now = Date.now()) {
      sweep(now);
      if (rows.size < 300 || rows.has(id))
        rows.set(id, { at: now, ring: null });
    },
    current(id: string, now = Date.now()) {
      sweep(now);
      const r = rows.get(id);
      return r && now - r.at < 35000 ? r.ring : null;
    },
  };
}
const shared = globalThis as typeof globalThis & {
  dvRingRegistry?: ReturnType<typeof makeRegistry>;
};
export const ringing = (shared.dvRingRegistry ??= makeRegistry());
