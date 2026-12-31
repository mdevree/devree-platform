import { currentDesk, type Desk } from "./desk";
import { macGroups, suggestValuationContext } from "./context";
import { callReview } from "./callReview";
import { type MacEvent, windowStamps, workWindow } from "./mac";
import { prisma } from "@/lib/prisma";
import { getContactNumber } from "@/lib/phone";
import { searchContactByPhone } from "@/lib/mautic";
import { findAutoProjectForCall } from "@/lib/callProjects";
import { amsterdamTime, normalizePbxPhone } from "@/lib/pbx/core";
import { speechLinks } from "@/lib/pbx/spraakView";
import { digest } from "@/lib/pbx/spraak";
import { endPrefix } from "@/lib/pbx/spraakPair";
import {
  dayOf,
  journeys,
  minute,
  type Block,
  type Day,
  type DayCall,
  type FocusBlock,
  type StoreRow,
} from "./core";
import { get, meetings, rows, timeline } from "./store";

export async function personalCalls(
  owner: string,
  day: string,
  items: StoreRow[],
  review: boolean | "daily" = false,
) {
  const from = amsterdamTime(day, 0),
    to = amsterdamTime(day, 1440);
  const [links, mobile] = await Promise.all([
    speechLinks("pbx-owner-" + digest(owner)),
    prisma.appSetting.findMany({
      where: { key: { startsWith: "mobile_call:" }, updatedAt: { gte: from } },
    }),
  ]);
  const personal = new Map<string, { start: number; end: number }>();
  for (const row of mobile) {
    const r = row.value as {
      userId: string;
      callId: string;
      input?: {
        connected?: boolean;
        startedAt: string;
        endedAt: string;
        contactConfirmed: boolean;
      };
    };
    if (r.userId !== owner || !r.input?.contactConfirmed) continue;
    const start = Date.parse(r.input.startedAt);
    if (start >= +from && start < +to)
      personal.set(r.callId, {
        start,
        end: r.input.connected === true ? Date.parse(r.input.endedAt) : 0,
      });
  }
  for (const [id, p] of links)
    if (p.timestamp >= from && p.timestamp < to)
      personal.set(id, { start: +p.timestamp, end: 0 });
  if (!personal.size) return [];
  const calls = await prisma.call.findMany({
    where: { id: { in: [...personal.keys()] }, status: "ended" },
    orderBy: { timestamp: "asc" },
  });
  const ends = await prisma.pbxEvent.findMany({
    where: { id: { in: calls.map((c) => endPrefix + c.id) } },
  });
  const results: DayCall[] = [];
  for (const c of calls) {
    const stamp = personal.get(c.id)!;
    const number = getContactNumber(
      c.direction,
      c.callerNumber,
      c.destinationNumber,
    );
    const correction = items.find((r) => r.ref === "call:" + c.id)?.payload as
      | {
          duration?: number;
          later?: boolean;
          skip?: boolean;
          confirmed?: boolean;
          noProject?: boolean;
        }
      | undefined;
    if (correction?.skip) continue;
    const event = ends.find(
      (e) => e.id === endPrefix + c.id && e.callId === c.id,
    );
    const measuredEnd = stamp.end || Number(event?.createdAt || 0);
    const hasEvidence =
      !!correction?.confirmed ||
      (measuredEnd > stamp.start &&
        measuredEnd <= Math.min(Date.now(), +to) &&
        measuredEnd - stamp.start <= 12 * 60 * minute);
    let checked = true;
    if (
      review &&
      hasEvidence &&
      (!correction?.later || (review === "daily" && !c.mauticContactId)) &&
      (!c.mauticContactId || !c.projectId) &&
      normalizePbxPhone(number)
    ) {
      try {
        const found = !c.mauticContactId
          ? await searchContactByPhone(number, true)
          : null;
        const contactId = c.mauticContactId || found?.id;
        if (contactId) {
          const project =
            c.projectId || correction?.noProject || correction?.later
              ? null
              : await findAutoProjectForCall({
                  mauticContactId: contactId,
                  contactNumber: number,
                });
          if (found || project) {
            const result = await prisma.call.updateMany({
              where: {
                id: c.id,
                updatedAt: c.updatedAt,
                mauticContactId: c.mauticContactId,
                projectId: c.projectId,
              },
              data: {
                ...(found
                  ? {
                      mauticContactId: found.id,
                      contactName: [found.firstname, found.lastname]
                        .filter(Boolean)
                        .join(" "),
                    }
                  : {}),
                ...(project ? { projectId: project.id } : {}),
              },
            });
            if (!result.count) checked = false;
            const fresh = await prisma.call.findUnique({ where: { id: c.id } });
            if (fresh) Object.assign(c, fresh);
          }
        }
      } catch {
        checked = false;
      }
    }

    results.push({
      id: c.id,
      start: stamp.start,
      ...callReview({
        start: stamp.start,
        measuredEnd,
        now: Date.now(),
        dayEnd: +to,
        contact: !!c.mauticContactId,
        project: !!c.projectId,
        checked,
        correction,
      }),
      contact: !!c.mauticContactId,
      name: c.contactName || "",
      number,
      project: c.projectId || "",
      later: correction?.later,
      checked,
    });
  }
  return results;
}
export async function loadDay(
  owner: string,
  day: string,
  review: boolean | "daily" = false,
): Promise<Day> {
  const now = Date.now();
  const [items, agenda, projects, ack] = await Promise.all([
    rows(owner, day),
    meetings(day),
    prisma.project.findMany({
      select: { id: true, name: true, type: true },
      orderBy: { updatedAt: "desc" },
    }),
    get<{ at: number; active: string; manual: boolean; until: number }>(
      owner,
      "pbx",
    ),
  ]);
  const { tracks, visits, focus, until, automatic } = timeline(
    items,
    agenda,
    now,
  );
  const calls = await personalCalls(owner, day, items, review);
  const blocks = items
    .filter((r) => r.kind === "block")
    .map((r) => r.payload as Block);
  const suggestions: Block[] = [];
  for (const c of calls) {
    if (c.end)
      (c.needsReview ? suggestions : blocks).push({
        id: "call-" + c.id,
        work: "Telefoon",
        project: c.project,
        start: c.start,
        end: c.end,
        call: c.id,
        source: "Kantoor",
      });
  }
  function suggest(b: Block) {
    if (
      b.end > now ||
      b.start >= b.end ||
      dayOf(b.end - 1) !== day ||
      items.some((r) => r.ref === "block:" + b.id || r.ref === "skip:" + b.id)
    )
      return;
    suggestions.push({
      ...b,
      later: items.some((r) => r.ref === "later:" + b.id),
    });
  }
  for (const a of visits)
    suggest({
      id: "visit-" + a.id,
      start: a.start,
      end: a.end,
      project: a.project,
      work: /taxatie/i.test(a.name)
        ? "Taxatie"
        : /bezichtig/i.test(a.name)
          ? "Bezichtiging"
          : /verkoop/i.test(a.name)
            ? "Verkoop"
            : "Overleg",
      source: "Agenda · " + a.name,
    });
  for (const t of tracks)
    for (const j of journeys(t)) {
      const target = visits.find(
        (v) => Math.abs(j.end - v.start) < 20 * minute,
      );
      suggest({
        id: "trip-" + j.start,
        start: j.start,
        end: j.end,
        project: target?.project || "",
        work: "Reistijd",
        source: "Gps · " + (j.distance / 1000).toFixed(1) + " km",
      });
    }
  const events = items
    .filter((r) => r.kind === "mac")
    .map((r) => r.payload as MacEvent);
  const periods = windowStamps(items);
  const current = workWindow(periods, now);
  const last = current
    ? events
        .filter((e) => e.workStart === current.start)
        .sort((a, b) => b.at - a.at)[0]
    : undefined;
  const desk = currentDesk(
    items.find((r) => r.ref === "desk:" + day)?.payload as Desk | undefined,
    current,
  );
  const hidden = new Set(
    items.filter((r) => r.kind === "skip").map((r) => r.ref),
  );
  const edits = new Set(blocks.map((b) => b.id));
  const removed: [string, number][] = [];
  for (const r of items) {
    if (r.ref.startsWith("skip:pin-")) {
      const { measuredEnd } = r.payload as { measuredEnd?: number };
      if (measuredEnd) removed.push([r.ref.slice(5), measuredEnd]);
    }
  }
  for (const group of macGroups(events, periods, now, calls, blocks, removed)) {
    if (!group.id.startsWith("pin-")) suggest(group);
    else if (!edits.has(group.id) && !hidden.has("skip:" + group.id))
      blocks.push(group);
  }
  suggestValuationContext(
    suggestions,
    blocks,
    calls,
    events,
    periods,
    new Set(projects.filter((p) => p.type === "TAXATIE").map((p) => p.id)),
  );
  const alerts = items
    .filter((r) => r.kind === "alert")
    .map((r) => r.payload as Day["alerts"][number]);
  const fresh = ack && now - ack.at < 15000 && dayOf(now) === day;
  return {
    day,
    macStatus: {
      desk,
      latest: periods.reduce((n, t) => Math.max(n, t.start), 0),
      current,
      last: last ? { at: last.at, work: last.work } : undefined,
    },
    blocks,
    suggestions,
    visits,
    tracks,
    calls,
    projects: projects.map(({ id, name, type }) => ({
      id,
      name,
      valuation: type === "TAXATIE",
    })),
    alerts,
    focus,
    focusChangedAt:
      (items.find((r) => r.kind === "focus")?.payload as FocusBlock | undefined)
        ?.changedAt ?? 0,
    acknowledgedAt: fresh ? ack.at : 0,
    until,
    automatic,
    ack: fresh ? ack.until : -1,
    active: fresh ? ack.active : "",
    manual: fresh ? ack.manual : false,
  };
}
