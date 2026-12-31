import { minute, type Track, type StoreRow } from "./core";
export type WindowStamp = Pick<Track, "start" | "limit" | "end"> & {
  desktop?: boolean;
};

export function windowStamps(items: StoreRow[]): WindowStamp[] {
  return items
    .filter((r) => r.kind === "track" || r.kind === "desktop")
    .map((r) => {
      const { start, limit, end } = r.payload as WindowStamp;
      return { start, limit, end, desktop: r.kind === "desktop" };
    });
}

export function desktopChange(
  stamps: WindowStamp[],
  now: number,
  limit: number,
  action: "desktopStart" | "desktopStop",
  expected: number,
) {
  const active = workWindow(stamps, now);
  const latest = stamps.reduce((t, s) => Math.max(t, s.start), 0);
  if (!Number.isSafeInteger(expected) || expected !== latest || now >= limit)
    return null;
  if (action === "desktopStart") {
    if (
      active ||
      latest >= now ||
      stamps.some((s) => s.end !== undefined && s.end > now)
    )
      return null;
    return { start: now, limit };
  }
  if (!active?.desktop || active.start !== expected) return null;
  return { start: active.start, limit: active.limit, end: now };
}

export type MacEvent = {
  at: number;
  work: string;
  project: string;
  pinned?: boolean;
  workStart?: number;
};

// Never revive a superseded open segment when the newest segment closes.
export function workWindow(stamps: WindowStamp[], now: number) {
  const sorted = [...stamps].sort((a, b) => b.start - a.start);
  const t = sorted[0];
  if (
    !t ||
    !Number.isSafeInteger(t.start) ||
    !Number.isSafeInteger(t.limit) ||
    t.start > now ||
    t.end !== undefined ||
    now >= t.limit ||
    sorted[1]?.start === t.start
  )
    return null;
  return {
    start: t.start,
    limit: t.limit,
    ...(t.desktop ? { desktop: true } : {}),
  };
}

// The phone can report an earlier stop after reconnecting. Never bridge a
// private pause or turn a missing heartbeat into a long block of work.
export function macIntervals(
  events: MacEvent[],
  tracks: WindowStamp[],
  now: number,
) {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const result = [];
  for (const [i, e] of sorted.entries()) {
    if (e.work === "Stop") continue;
    let end = sorted[i + 1]?.at ?? Infinity;
    if (e.workStart !== undefined) {
      const segment = tracks.find((t) => t.start === e.workStart);
      if (!segment || e.at < segment.start) continue;
      const boundary = Math.min(
        segment.end ?? segment.limit,
        segment.limit,
        ...tracks.filter((t) => t.start > segment.start).map((t) => t.start),
      );
      if (boundary <= now) end = Math.min(end, boundary);
    }
    if (
      end <= now &&
      end > e.at &&
      end - e.at <= (e.pinned ? 95000 : 6 * minute)
    )
      result.push({ ...e, end });
  }
  return result;
}
