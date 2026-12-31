import { prisma } from "@/lib/prisma";
import { dayOf } from "@/lib/werkdag/core";
import {
  identity,
  response,
  rows,
  meetings,
  timeline,
} from "@/lib/werkdag/store";
import { lastMac, snapshot } from "@/lib/werkdag/live";

export async function GET(req: Request) {
  const who = await identity();
  if (!who) return response(null, 403);
  const id = req.headers.get("x-werkdag-segment");
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return response(null, 400);
  const now = Date.now(),
    day = dayOf(now);
  const data = await rows(who.owner, day);
  const current = data.find(
    (r) => r.ref === "route:" + id && r.kind === "track",
  );
  if (!current) return response(null, 409);
  const { tracks, focus, visits } = timeline(
    data.filter((r) => r.kind !== "track" || r === current),
    await meetings(day),
    now,
  );
  const track = tracks[0];
  if (
    !track ||
    track.id !== id ||
    track.end ||
    track.start > now ||
    track.limit <= now
  )
    return response(null, 409);
  const mac = lastMac(data, now, track.start);
  const project = mac?.project
    ? await prisma.project.findUnique({
        where: { id: mac.project },
        select: { type: true },
      })
    : null;
  return response(snapshot(now, track, visits, data, focus, project?.type));
}
