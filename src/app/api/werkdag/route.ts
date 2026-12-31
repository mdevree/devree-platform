import { internalProject } from "@/lib/werkdag/internal";
import {
  changeDesk,
  currentDesk,
  acceptsSample,
  type Desk,
} from "@/lib/werkdag/desk";
import { selectedMeasurements } from "@/lib/werkdag/context";
import { desktopChange } from "@/lib/werkdag/mac";
import { amsterdamTime } from "@/lib/pbx/core";
import { prisma } from "@/lib/prisma";
import {
  dayOf,
  focusChange,
  focusAfterStop,
  type FocusBlock,
  question,
  moving,
  type Track,
  validDay,
  validBlock,
  kinds,
  minute,
  type Point,
} from "@/lib/werkdag/core";
import {
  response,
  identity,
  isPost,
  currentWorkWindow,
  readWorkStamps,
  get,
  put,
  meetings,
  rows,
} from "@/lib/werkdag/store";
import { loadDay, personalCalls } from "@/lib/werkdag/day";
const bad = () =>
  response({ error: "Controleer de invoer of vernieuw de werkdag." }, 400);
export async function GET(req: Request) {
  const who = await identity();
  if (!who) return response(null, 403);
  const day = new URL(req.url).searchParams.get("day") || dayOf(Date.now());
  if (!validDay(day)) return bad();
  return response(await loadDay(who.owner, day));
}
export async function POST(req: Request) {
  if (!isPost(req)) return response(null, 403);
  const who = await identity();
  if (!who) return response(null, 403);
  const v = await req.json().catch(() => null);
  if (!v || typeof v !== "object") return bad();
  const { owner } = who,
    now = Date.now(),
    today = dayOf(now),
    day = v.day || today;
  if (typeof day !== "string" || !validDay(day) || day > today) return bad();
  const id = v.id;
  const validId = typeof id === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(id);
  let label = "";
  if (v.project) {
    if (typeof v.project !== "string") return bad();
    const local = internalProject(v.project);
    if (local && !["desk", "mac", "save"].includes(v.action)) return bad();
    const target =
      local ??
      (await prisma.project.findUnique({
        where: { id: v.project },
        select: { id: true, name: true },
      }));
    if (!target) return bad();
    label = target.name || "";
  }
  if (
    (v.action === "remove" || v.action === "save") &&
    validId &&
    id.startsWith("pin-") &&
    (!Number.isSafeInteger(v.measuredEnd) ||
      v.measuredEnd <= Number(id.slice(4)) ||
      v.measuredEnd > now ||
      dayOf(v.measuredEnd - 1) !== day)
  )
    return bad();
  switch (v.action) {
    case "vragen": {
      if (day !== today) return bad();
      const data = await rows(owner, day);
      if (
        moving(
          data.filter((r) => r.kind === "track").map((r) => r.payload as Track),
          now,
        )
      )
        return response({ hint: "" });
      const ack = await get<{ at: number; active: string }>(owner, "pbx");
      if (ack?.active && now - ack.at < 15000) return response({ hint: "" });
      return response({ hint: question(await loadDay(owner, day, true), now) });
    }
    case "later":
      if (!validId || id.startsWith("call-")) return bad();
      await put(owner, day, "later", "later:" + id, {});
      break;
    case "review":
      return response(
        await loadDay(owner, day, v.daily === true ? "daily" : true),
      );
    case "macGroup": {
      if (!v.project || !Array.isArray(v.selection) || v.selection.length > 60)
        return bad();
      const p = await prisma.project.findUnique({
        where: { id: v.project },
        select: { type: true },
      });
      if (p?.type !== "TAXATIE") return bad();
      const fresh = await loadDay(owner, day);
      const chosen = selectedMeasurements(
        fresh.suggestions,
        v.project,
        v.selection,
      );
      if (!chosen || chosen.some((b) => !validBlock(b, day, now)))
        return response(
          { error: "Metingen gewijzigd. Controleer de selectie opnieuw." },
          409,
        );
      // Do not upsert over a correction made in another window.
      await prisma.$transaction(async (tx) => {
        for (const b of chosen) {
          await tx.$executeRaw`INSERT INTO workday_entries(owner,ref,day,kind,payload) VALUES(${owner},${"block:" + b.id},${day},'block',${JSON.stringify(b)})`;
        }
      });
      break;
    }
    case "save": {
      if (!validBlock(v, day, now) || id.startsWith("call-")) return bad();
      const { work, project, start, end } = v;
      const old = await get<{ id: string }>(owner, "block:" + id);
      if (
        old &&
        !(await rows(owner, day)).some((row) => row.ref === "block:" + id)
      )
        return bad();
      await put(owner, day, "block", "block:" + id, {
        id,
        ...(id.startsWith("pin-") ? { measuredEnd: v.measuredEnd } : {}),
        start,
        end,
        work,
        project,
      });
      break;
    }
    case "hide":
      if (!validId) return bad();
      await put(owner, day, "skip", "skip:" + id, {});
      break;
    case "remove":
      if (!validId) return bad();
      await prisma.$transaction(async (tx) => {
        if (id.startsWith("pin-"))
          await put(
            owner,
            day,
            "skip",
            "skip:" + id,
            { measuredEnd: v.measuredEnd },
            tx,
          );
        await tx.$executeRaw`DELETE FROM workday_entries WHERE owner=${owner} AND day=${day} AND kind='block' AND ref=${"block:" + id}`;
      });
      break;
    case "callTime": {
      if (!validId || typeof v.project !== "string") return bad();
      const c = (await personalCalls(owner, day, await rows(owner, day))).find(
        (x) => x.id === id,
      );
      if (!c?.contact || !c.end || c.needsReview) return bad();
      // This only labels the time. Never rewrite a caller's CRM project here.
      await put(owner, day, "callTime", "callTime:" + id, {
        project: v.project,
      });
      break;
    }
    case "call": {
      if (!validId) return bad();
      const c = (await personalCalls(owner, day, await rows(owner, day))).find(
        (c) => c.id === id,
      );
      if (
        !c ||
        (v.confirmed && (v.skip || v.later)) ||
        (v.noProject && c.project && v.confirmed && !v.project)
      )
        return bad();
      const duration =
        v.duration == null ? (c.end ? c.end - c.start : 0) : Number(v.duration);
      if (
        !Number.isSafeInteger(duration) ||
        duration < 0 ||
        duration > 12 * 60 * minute ||
        c.start + duration > now ||
        dayOf(c.start + duration) !== day
      )
        return bad();
      if (
        v.confirmed &&
        (!duration || !c.contact || !(v.project || c.project || v.noProject))
      )
        return bad();
      if (
        v.confirmed &&
        !v.skip &&
        !v.later &&
        v.project &&
        v.project !== c.project
      ) {
        const result = await prisma.call.updateMany({
          where: { id, projectId: c.project || null },
          data: { projectId: v.project },
        });
        if (!result.count) return response(null, 409);
      }
      await put(owner, day, "call", "call:" + id, {
        duration,
        later: !!v.later,
        confirmed: !!v.confirmed,
        noProject: !!v.noProject && !v.project,
        skip: !!v.skip,
      });
      break;
    }
    case "visit": {
      const a = (await meetings(day)).find((a) => a.id === id);
      if (!a) return bad();
      const old = await get<{ pin?: Point }>(owner, "visit:" + id);
      let pin = old?.pin;
      if (v.pin) {
        const { lat, lon } = v.pin;
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180
        )
          return bad();
        pin = { lat, lon, t: now, accuracy: 0 };
      }
      await put(owner, day, "visit", "visit:" + id, {
        skip: !!v.skip,
        pin,
        address: a.aglocation,
      });
      break;
    }
    case "focus": {
      if (day !== today || typeof v.on !== "boolean") return bad();
      if (v.expected !== undefined && !Number.isSafeInteger(v.expected))
        return bad();
      const key = "focus:" + day;
      const change = await prisma.$transaction(async (tx) => {
        const current = await get<FocusBlock>(owner, key, tx, true);
        const block = focusChange(current, v.expected, v.on, now);
        if (!block) return null;
        await put(owner, day, "focus", key, block, tx);
        return block;
      });
      if (!change)
        return response({ error: "Focus is ondertussen gewijzigd." }, 409);
      return response({
        ok: true,
        focus: change.until,
        changedAt: change.changedAt,
      });
    }
    case "auto":
      if (day !== today || typeof v.on !== "boolean") return bad();
      await put(owner, day, "enabled", "auto:" + day, { active: v.on });
      break;
    case "desktopStart":
    case "desktopStop": {
      if (day !== today || !Number.isSafeInteger(v.expected)) return bad();
      const saved = await prisma.$transaction(async (tx) => {
        const stamps = await readWorkStamps(owner, day, tx, true);
        const at = Date.now();
        if (dayOf(at) !== day) return false;
        const segment = desktopChange(
          stamps,
          at,
          +amsterdamTime(day, 1260),
          v.action,
          v.expected,
        );
        if (!segment) return false;
        await put(
          owner,
          day,
          "desktop",
          "desktop:" + segment.start,
          segment,
          tx,
        );
        if (v.action === "desktopStop") {
          const key = "focus:" + day;
          const previous = await get<FocusBlock>(owner, key, tx, true);
          const stopped = focusAfterStop(previous, at, Date.now());
          if (stopped) await put(owner, day, "focus", key, stopped, tx);
        }
        return true;
      });
      if (!saved)
        return response(
          { error: "Werkdag gewijzigd of afgelopen. Vernieuw de pagina." },
          409,
        );
      break;
    }
    case "desk": {
      if (day !== today || !Number.isSafeInteger(v.workStart)) return bad();
      const ok = await prisma.$transaction(async (tx) => {
        const w = await currentWorkWindow(owner, day, tx, true);
        if (!w || w.start !== v.workStart) return false;
        const key = "desk:" + day;
        const previous = currentDesk(await get<Desk>(owner, key, tx, true), w);
        const choice = changeDesk(previous, w.start, v);
        if (!choice) return false;
        choice.since = Date.now();
        choice.label =
          (choice.mode === "pause" ? previous?.label : label)
            ?.split(",")[0]
            .slice(0, 55) || "";
        await put(owner, day, "desk", key, choice, tx);
        // Close exactly at the user's action. A new measured heartbeat must start the next interval.
        await put(
          owner,
          day,
          "mac",
          "mac:" + crypto.randomUUID(),
          {
            work: "Stop",
            changed:
              !!previous?.project &&
              choice.mode === "pin" &&
              previous.project !== choice.project,
            project: "",
            at: Date.now(),
            workStart: w.start,
          },
          tx,
        );
        return true;
      });
      if (!ok)
        return response({ error: "Keuze gewijzigd of werkdag gestopt." }, 409);
      break;
    }
    case "mac": {
      if (
        day !== today ||
        !validId ||
        (!kinds.includes(v.work) && v.work !== "Stop")
      )
        return bad();
      if (!Number.isSafeInteger(v.workStart)) return bad();
      const saved = await prisma.$transaction(async (tx) => {
        const current = await currentWorkWindow(owner, day, tx, true);
        const at = Date.now();
        if (!current || current.start !== v.workStart || at >= current.limit)
          return false;
        const choice = currentDesk(
          await get<Desk>(owner, "desk:" + day, tx, true),
          current,
        );
        if (!acceptsSample(choice, v.work, v.project || "", v.revision))
          return false;
        await put(
          owner,
          day,
          "mac",
          "mac:" + id,
          {
            work: v.work,
            project: v.project || "",
            at,
            ...(choice?.mode === "pin" && v.work !== "Stop"
              ? { pinned: true }
              : {}),
            workStart: current.start,
          },
          tx,
        );
        return true;
      });
      if (!saved)
        return response({ error: "Geen bijbehorende actieve werkdag." }, 409);
      break;
    }
    case "seen": {
      if (!validId) return bad();
      const alert = await get<{ id: string; message: string }>(
        owner,
        "alert:" + id,
      );
      if (!alert) return bad();
      await put(owner, day, "alert", "alert:" + id, { ...alert, seen: true });
      break;
    }
    default:
      return bad();
  }
  return response({ ok: true });
}
