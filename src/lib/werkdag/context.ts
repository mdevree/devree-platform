import { minute, type Block, type DayCall } from "./core";
import { macIntervals, type WindowStamp, type MacEvent } from "./mac";

// Only measured time; never bridge gaps or infer a project from a phone number.
// Suggestions cannot become evidence for their neighbours.
export function suggestValuationContext(
  suggestions: Block[],
  confirmed: Block[],
  calls: DayCall[],
  events: MacEvent[],
  periods: WindowStamp[],
  valuations: Set<string>,
) {
  const anchors = confirmed.filter(
    (b) => b.project && (b.call || b.work === "Taxatie"),
  );
  for (const b of suggestions) {
    if (
      b.source !== "Mac" ||
      b.project ||
      b.later ||
      !["Overig", "Taxatie"].includes(b.work)
    )
      continue;
    const origin = events.find(
      (e) => e.at === b.start && e.workStart !== undefined,
    );
    const period = periods.find((t) => t.start === origin?.workStart);
    if (!period) continue;
    const stop = Math.min(
      period.end ?? period.limit,
      period.limit,
      ...periods.filter((t) => t.start > period.start).map((t) => t.start),
    );
    if (b.start < period.start || b.end > stop) continue;
    const from = Math.max(period.start, b.start - 10 * minute),
      to = Math.min(stop, b.end + 10 * minute);
    const nearby = (x: { start: number; end: number }) =>
      x.start < to && x.end > from;
    const evidence = anchors.filter(
      (a) => a.start >= period.start && a.end <= stop && nearby(a),
    );
    if (
      !evidence.length ||
      calls.some(
        (c) => c.needsReview && c.start < to && (c.end || c.start + 1) > from,
      )
    )
      continue;
    const id = evidence[0].project;
    if (!valuations.has(id)) continue;
    const conflict =
      confirmed.some(
        (a) =>
          nearby(a) &&
          (a.work === "Pauze" || (!!a.project && a.project !== id)),
      ) ||
      events.some(
        (e) => e.at >= from && e.at < to && e.project && e.project !== id,
      );
    if (conflict) continue;
    b.project = id;
    b.work = "Taxatie";
    b.source = evidence.some((a) => !a.call)
      ? "Mac · voorstel op basis van bevestigd werk"
      : "Mac · voorstel op basis van gesprek";
  }
}

export function selectedMeasurements(
  suggestions: Block[],
  project: string,
  selection: unknown,
) {
  if (
    !project ||
    !Array.isArray(selection) ||
    !selection.length ||
    selection.length > 60
  )
    return null;
  const seen = new Set<string>();
  const result: Block[] = [];
  for (const entry of selection) {
    if (!entry || typeof entry.id !== "string" || seen.has(entry.id))
      return null;
    const b = suggestions.find((s) => s.id === entry.id);
    if (
      !b ||
      !b.id.startsWith("mac-") ||
      b.later ||
      b.call ||
      b.project !== project ||
      b.start !== entry.start ||
      b.end !== entry.end ||
      b.work !== entry.work ||
      !["Overig", "Taxatie", "Nawerk", "Administratie"].includes(b.work)
    )
      return null;
    seen.add(b.id);
    result.push({
      id: b.id,
      start: b.start,
      end: b.end,
      project,
      work: "Taxatie",
    });
  }
  return result;
}

// Once a growing proposal has been saved, later samples need their own ID.
export function macGroups(
  events: MacEvent[],
  periods: WindowStamp[],
  now: number,
  calls: DayCall[],
  confirmed: Block[],
  removed: [string, number][] = [],
) {
  const saved = new Map<string, number>(removed);
  for (const b of confirmed) saved.set(b.id, b.measuredEnd ?? b.end);
  const result: Block[] = [];
  let group: Block | undefined;
  for (const e of macIntervals(events, periods, now)) {
    const id = (e.pinned ? "pin-" : "mac-") + e.at;
    const after =
      !e.pinned &&
      calls.find(
        (c) =>
          c.end &&
          c.end <= e.at &&
          e.at - c.end < 5 * minute &&
          c.project &&
          c.project === e.project,
      );
    const work = after ? "Nawerk" : e.work;
    if (
      group &&
      group.end === e.at &&
      (saved.get(group.id) ?? Infinity) > e.at &&
      !saved.has(id) &&
      group.id.startsWith("pin-") === !!e.pinned &&
      !periods.some((t) => t.start > group!.start && t.start <= e.at) &&
      group.project === e.project &&
      group.work === work
    ) {
      group.end = e.end;
      continue;
    }
    if (group) result.push(group);
    group = {
      id,
      start: e.at,
      end: e.end,
      project: e.project,
      work,
      source: e.pinned ? "Mac · gekozen dossier" : "Mac",
    };
  }
  if (group) result.push(group);
  return result;
}
