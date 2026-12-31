import { digest } from "@/lib/pbx/spraak";
import { prisma } from "@/lib/prisma";
import { dayOf, validTrack, type Track } from "@/lib/werkdag/core";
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
    return true;
  });
  return ok ? response({ accepted: incoming.id }) : response(null, 409);
}
