import { digest } from "@/lib/pbx/spraak";
import { prisma } from "@/lib/prisma";
import {
  dayOf,
  validTrack,
  focusAppliesAtStop,
  type FocusBlock,
  type Track,
} from "@/lib/werkdag/core";
import { get, identity, isPost, put, response } from "@/lib/werkdag/store";
export async function POST(req: Request) {
  if (!isPost(req)) return response(null, 403);
  const who = await identity();
  if (!who) return response(null, 403);
  const v = await req.json().catch(() => null);
  if (v?.account !== digest("workday-v1:" + who.owner))
    return response(null, 403);
  if (!validTrack(v, Date.now())) return response(null, 400);
  const incoming: Track = v,
    ref = "route:" + incoming.id;
  const ok = await prisma.$transaction(async (tx) => {
    const old = await get<Track>(who.owner, ref, tx, true);
    if (
      old &&
      (old.start !== incoming.start ||
        (old.end !== undefined && old.end !== incoming.end))
    )
      return false;
    const points = new Map((old?.points ?? []).map((p) => [p.t, p]));
    for (const { lat, lon, t, accuracy } of incoming.points)
      if (!points.has(t)) points.set(t, { lat, lon, t, accuracy });
    const sorted = [...points.values()].sort((a, b) => a.t - b.t);
    if (incoming.end !== undefined && sorted.some((p) => p.t > incoming.end!))
      return false;
    const { id, start, limit, end } = incoming;
    await put(
      who.owner,
      dayOf(start),
      "track",
      ref,
      { id, start, limit, end, points: sorted },
      tx,
    );
    // Mobile 1.15 reports a closed segment on End Workday and Privacy Pause.
    // Close only a personal focus block active at that time, even on offline sync.
    const day = dayOf(start);
    if (end !== undefined && old?.end === undefined) {
      // Only provisional Mac samples for this exact segment. A late phone
      // stop must not retain a private project or activity after the boundary.
      await tx.$executeRaw`UPDATE workday_entries
        SET payload=JSON_OBJECT('work','Stop','project','','at',${end},'workStart',${start})
        WHERE owner=${who.owner} AND day=${day} AND kind='mac'
          AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.workStart'))=${String(start)}
          AND CAST(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.at')) AS UNSIGNED)>=${end}`;
    }
    if (
      end !== undefined &&
      old?.end === undefined &&
      day === dayOf(Date.now())
    ) {
      const key = "focus:" + day;
      const focus = await get<FocusBlock>(who.owner, key, tx, true);
      // Mark the stop even when a start request from an older screen is still in flight.
      const lastChange = focus?.changedAt ?? 0;
      if (
        focusAppliesAtStop(focus, end) ||
        ((!focus || !focus.until) && lastChange <= end)
      ) {
        await put(
          who.owner,
          day,
          "focus",
          key,
          { until: 0, changedAt: Math.max(Date.now(), lastChange + 1) },
          tx,
        );
      }
    }
    return true;
  });
  return ok ? response({ accepted: incoming.id }) : response(null, 409);
}
