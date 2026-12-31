import { amsterdamTime, localParts } from "../pbx/core";
export const minute = 60000;
export const kinds = [
  "Taxatie",
  "Verkoop",
  "Aankoop",
  "Bezichtiging",
  "Reistijd",
  "Telefoon",
  "Nawerk",
  "Administratie",
  "Marketing",
  "Overleg",
  "Ontwikkeling",
  "Overig",
  "Pauze",
];
export type Block = {
  id: string;
  start: number;
  end: number;
  work: string;
  project: string;
  source?: string;
  measuredEnd?: number;
  later?: boolean;
  call?: string;
};
export type Point = { t: number; lat: number; lon: number; accuracy: number };
export type Track = {
  id: string;
  start: number;
  limit: number;
  end?: number;
  points: Point[];
};
export type Visit = {
  id: string;
  start: number;
  end: number;
  name: string;
  project: string;
  address: string;
  external: boolean;
  pin?: Point;
  skip?: boolean;
};
export type DayCall = {
  id: string;
  start: number;
  end: number;
  name: string;
  project: string;
  contact: boolean;
  number: string;
  later?: boolean;
  checked?: boolean;
  needsReview?: boolean;
  context?: string;
  timeProject?: string;
};
export type StoreRow = { ref: string; kind: string; payload: unknown };
export type Day = {
  changes?: number;
  macStatus?: {
    desk?: import("./desk").Desk;
    latest: number;
    current: { start: number; limit: number; desktop?: boolean } | null;
    last?: { at: number; work: string };
  };
  day: string;
  blocks: Block[];
  suggestions: Block[];
  visits: Visit[];
  tracks: Track[];
  calls: DayCall[];
  projects: {
    id: string;
    name: string;
    valuation?: boolean;
    archived?: boolean;
    internal?: boolean;
    work?: string;
    priority?: boolean;
  }[];
  alerts: { id: string; message: string; seen: boolean }[];
  focus: number;
  focusChangedAt?: number;
  acknowledgedAt?: number;
  until: number;
  ack: number;
  active: string;
  manual: boolean;
  automatic: boolean;
};
export const dayOf = (at: number) => localParts(new Date(at)).day;
export function validDay(day: string) {
  return (
    /^20\d\d-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    dayOf(+amsterdamTime(day, 0)) === day
  );
}
export function ownerAllowed(
  id: string | undefined,
  owner: string | undefined,
  active: boolean,
) {
  return !!id && id === owner && active;
}
export function validBlock(b: Block, day: string, now: number) {
  return (
    b &&
    typeof b.id === "string" &&
    /^[a-z0-9_-]{1,100}$/i.test(b.id) &&
    kinds.includes(b.work) &&
    typeof b.project === "string" &&
    b.project.length <= 100 &&
    Number.isSafeInteger(b.start) &&
    Number.isSafeInteger(b.end) &&
    b.start < b.end &&
    b.end <= now + 1000 &&
    dayOf(b.start) === day &&
    dayOf(b.end - 1) === day
  );
}
export function validTrack(v: Track, now: number) {
  if (
    !v ||
    typeof v.id !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(v.id) ||
    !Number.isSafeInteger(v.start) ||
    v.start < 1700000000000 ||
    v.start > now + 30000 ||
    !Array.isArray(v.points) ||
    v.points.length > 120
  )
    return false;
  const limit = +amsterdamTime(dayOf(v.start), 1260);
  if (
    v.start >= limit ||
    v.limit !== limit ||
    (v.end !== undefined &&
      (!Number.isSafeInteger(v.end) ||
        v.end < v.start ||
        v.end > limit ||
        v.end > now + 30000))
  )
    return false;
  return v.points.every(
    (p, i) =>
      p &&
      Number.isSafeInteger(p.t) &&
      p.t >= v.start &&
      p.t < limit &&
      p.t <= (v.end ?? now + 30000) &&
      p.t <= now + 30000 &&
      (!i || p.t > v.points[i - 1].t) &&
      [p.lat, p.lon, p.accuracy].every(Number.isFinite) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lon) <= 180 &&
      p.accuracy >= 0 &&
      p.accuracy <= 100,
  );
}
// Sweep half-open intervals. An interruption wins over travel. Equal kinds use the latest start.
export function allocate(
  blocks: Block[],
  segment?: (b: Block, start: number, end: number) => void,
) {
  const rows = blocks.map((b) => ({ ...b, elapsed: b.end - b.start, net: 0 }));
  const edges = [...new Set(rows.flatMap((r) => [r.start, r.end]))].sort(
    (a, b) => a - b,
  );
  const rank = (k: string) =>
    k === "Pauze"
      ? 5
      : k === "Telefoon"
        ? 4
        : k === "Nawerk"
          ? 3
          : k === "Reistijd"
            ? 1
            : 2;
  for (let i = 1; i < edges.length; i++) {
    const active = rows
      .filter((b) => b.start <= edges[i - 1] && b.end >= edges[i])
      .sort(
        (a, b) =>
          rank(b.work) - rank(a.work) ||
          b.start - a.start ||
          a.id.localeCompare(b.id),
      );
    if (active.length && active[0].work !== "Pauze") {
      active[0].net += edges[i] - edges[i - 1];
      segment?.(active[0], edges[i - 1], edges[i]);
    }
  }
  return rows;
}
export function meters(a: Point, b: Point) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) *
      Math.cos(b.lat * r) *
      Math.sin(((a.lon - b.lon) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function journeys(track: Track) {
  const trips: { start: number; end: number; distance: number }[] = [];
  let last: (typeof trips)[number] | undefined;
  for (let i = 1; i < track.points.length; i++) {
    const a = track.points[i - 1],
      b = track.points[i],
      d = meters(a, b),
      dt = b.t - a.t;
    if (
      dt <= 0 ||
      dt > 5 * minute ||
      d > dt * 0.06 ||
      d < Math.max(15, a.accuracy, b.accuracy)
    )
      continue;
    if (!last || a.t - last.end > 3 * minute) {
      last = { start: a.t, end: b.t, distance: 0 };
      trips.push(last);
    }
    last.end = b.t;
    last.distance += d;
  }
  return trips.filter((t) => t.distance > 200);
}
export function visitUntil(v: Visit, now: number, points: Point[]) {
  if (
    v.skip ||
    !v.external ||
    now < v.start - 15 * minute ||
    now >= v.end + 30 * minute
  )
    return 0;
  const plan = now >= v.start && now < v.end ? v.end : 0;
  if (!v.pin) return plan;
  const samples = points
    .filter(
      (p) => p.t >= v.start - 15 * minute && p.t <= now && p.accuracy <= 60,
    )
    .sort((a, b) => a.t - b.t);
  const last = samples.at(-1);
  if (!last) return plan;
  if (now - last.t > 5 * minute) {
    const previous = samples.at(-2);
    if (
      previous &&
      last.t - previous.t <= 5 * minute &&
      meters(last, v.pin) > 150 &&
      meters(previous, v.pin) > 150 &&
      samples.some((p) => meters(p, v.pin!) < 100)
    )
      return 0;
    return plan;
  }
  const recent = samples.filter((p) => now - p.t <= 5 * minute);
  const near = recent.filter((p) => meters(p, v.pin!) < 100);
  if (near.length && meters(last, v.pin) < 150)
    return Math.min(v.end + 30 * minute, last.t + 5 * minute);
  if (
    recent.length >= 2 &&
    recent.slice(-2).every((p) => meters(p, v.pin!) > 150)
  )
    return 0;
  return plan;
}
export type FocusBlock = { until: number; changedAt?: number };

export function focusChange(
  block: FocusBlock | undefined,
  expected: number | undefined,
  on: boolean,
  now: number,
) {
  const previous = block?.changedAt ?? 0;
  if ((expected !== undefined && expected !== previous) || previous > now)
    return null;
  const changedAt = Math.max(now, previous + 1);
  return { until: on ? changedAt + 45 * minute : 0, changedAt };
}

export function focusAppliesAtStop(block: FocusBlock | undefined, end: number) {
  // Before changedAt was stored a personal block always lasted 45 minutes.
  if (!block || block.until <= end) return false;
  return (block.changedAt ?? block.until - 45 * minute) <= end;
}

// End the same personal block on the Mac and iPhone. A newer choice wins.
export function focusAfterStop(
  block: FocusBlock | undefined,
  end: number,
  now: number,
) {
  const previous = block?.changedAt ?? 0;
  if (
    previous > end ||
    (block && block.until > end && !focusAppliesAtStop(block, end))
  )
    return;
  // Also invalidate a pending start from an old screen when focus was off.
  return { until: 0, changedAt: Math.max(now, previous + 1) };
}

export function quietUntil(
  now: number,
  manual: number,
  visits: Visit[],
  points: Point[],
) {
  return Math.max(
    manual > now ? manual : 0,
    ...visits.map((v) => visitUntil(v, now, points)),
  );
}
export function notifyTime(start: number, delay: number) {
  return start + delay * minute;
}
export function viewHint(start: number, end: number, now: number) {
  const min = Math.ceil((start - now) / minute);
  if (now >= end) return "Afgelopen";
  if (min <= 0) return "Nu bezig";
  return min < 61
    ? "Over " + min + " min"
    : dayOf(start) === dayOf(now)
      ? "Vandaag"
      : dayOf(start);
}

export function moving(tracks: Track[], now: number) {
  return tracks.some((track) => {
    if (track.end || now >= track.limit) return false;
    const latest = track.points.at(-1);
    if (!latest || now - latest.t > 5 * minute) return true;
    return track.points
      .slice(-30)
      .some((p) => latest.t - p.t <= 3 * minute && meters(latest, p) > 120);
  });
}
export function question(
  day: Pick<Day, "active" | "alerts" | "suggestions" | "calls" | "tracks">,
  now: number,
) {
  if (day.active || moving(day.tracks, now)) return "";
  if (day.alerts.some((a) => !a.seen)) return "Bericht van de balie";
  const c = day.calls.find((c) => c.needsReview && !c.later);
  if (c)
    return !c.checked
      ? "Relatie opnieuw controleren"
      : !c.contact
        ? "Wie sprak je?"
        : !c.end
          ? "Hoe lang belde je?"
          : !c.project
            ? "Welk dossier?"
            : "Gesprek controleren";
  if (day.suggestions.some((b) => !b.later && !b.call))
    return "Werkblokken controleren";
  return "";
}
