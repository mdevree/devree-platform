import { allocate, type Block, type DayCall, type StoreRow } from "./core";
import { macGroups } from "./context";
import { type MacEvent, windowStamps } from "./mac";
import { internalProject } from "./internal";

// The report and the live timeline use the same edits, removals and overlap rules.
export function measured(items: StoreRow[], calls: DayCall[], now: number) {
  const blocks = items
    .filter((r) => r.kind === "block")
    .map((r) => r.payload as Block);
  const suggestions: Block[] = [];
  for (const c of calls)
    if (c.end) {
      (c.needsReview ? suggestions : blocks).push({
        id: "call-" + c.id,
        work: "Telefoon",
        project: c.timeProject || c.project,
        start: c.start,
        end: c.end,
        call: c.id,
        source: "Kantoor",
      });
    }
  const events = items
    .filter((r) => r.kind === "mac")
    .map((r) => r.payload as MacEvent);
  const periods = windowStamps(items);
  const hidden = new Set(
    items.filter((r) => r.kind === "skip").map((r) => r.ref),
  );
  const edits = new Set(blocks.map((b) => b.id));
  const removed: [string, number][] = [];
  for (const r of items)
    if (r.ref.startsWith("skip:pin-")) {
      const { measuredEnd } = r.payload as { measuredEnd?: number };
      if (measuredEnd) removed.push([r.ref.slice(5), measuredEnd]);
    }
  const mac: Block[] = [];
  for (const group of macGroups(events, periods, now, calls, blocks, removed)) {
    if (!group.id.startsWith("pin-")) mac.push(group);
    else if (!edits.has(group.id) && !hidden.has("skip:" + group.id))
      blocks.push(group);
  }
  for (const c of calls) {
    const ids = new Set(
      blocks
        .filter(
          (b) =>
            !b.call &&
            b.work !== "Pauze" &&
            b.project &&
            !internalProject(b.project) &&
            b.start <= c.start &&
            c.start < b.end,
        )
        .map((b) => b.project),
    );
    if (
      ids.size === 1 &&
      !blocks.some(
        (b) => b.work === "Pauze" && b.start <= c.start && c.start < b.end,
      )
    )
      c.context = [...ids][0];
  }
  return { blocks, events, periods, mac, suggestions };
}

export function dayInsight(blocks: Block[]) {
  const parts: Block[] = [];
  const rows = allocate(blocks, (b, start, end) => {
    const prior = parts.at(-1);
    if (
      prior &&
      prior.end === start &&
      prior.work === b.work &&
      prior.project === b.project &&
      prior.call === b.call
    )
      prior.end = end;
    else parts.push({ ...b, start, end });
  });
  const calls = new Set<string>();
  let longest = 0,
    switches = 0;
  const interruptions = new Set<string>();
  const projects = new Map<string, number>();
  const work = new Map<string, number>();
  for (const [i, b] of parts.entries()) {
    const prev = parts[i - 1];
    const span = b.end - b.start;
    projects.set(b.project, (projects.get(b.project) || 0) + span);
    work.set(b.work, (work.get(b.work) || 0) + span);
    if (b.call) {
      calls.add(b.call);
      if (
        prev &&
        !prev.call &&
        prev.end === b.start &&
        b.project &&
        prev.project &&
        b.project !== prev.project &&
        blocks.some(
          (x) =>
            x.project === prev.project &&
            !x.call &&
            x.start < b.start &&
            x.end > b.start,
        )
      )
        interruptions.add(b.call);
    } else {
      longest = Math.max(longest, span);
      if (
        prev &&
        !prev.call &&
        prev.end === b.start &&
        b.project &&
        prev.project &&
        prev.project !== b.project
      )
        switches++;
    }
  }
  return {
    total: rows.reduce((s, b) => s + b.net, 0),
    longest,
    calls: calls.size,
    interruptions: interruptions.size,
    switches,
    projects,
    work,
  };
}
