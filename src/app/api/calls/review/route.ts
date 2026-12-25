import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { digest } from "@/lib/pbx/spraak";
import { automaticNote, speechAccess, speechLinks } from "@/lib/pbx/spraakView";
import { conceptView, isRating, type Rating } from "@/lib/profile/review";
import {
  numberKey,
  resolveCaller,
  type Identity,
} from "@/lib/profile/briefing";

const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const prefix = "profile_review:";
type Feedback = {
  version: string;
  rating: Rating;
  at: string;
  direction: string;
  followup: boolean;
  uncertain: boolean;
  reviewer: string;
  format: string;
  linked: boolean;
};
async function source(req: Request) {
  const user = (await auth())?.user?.id;
  if (!user || user !== process.env.WEBPHONE_USER_ID) return;
  const { owner, shared } = await speechAccess(user, true);
  const id = new URL(req.url).searchParams.get("callId") || "";
  if (
    !owner ||
    owner !== shared ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(id) ||
    id.startsWith("pbxspraak-")
  )
    return;
  const pbx = (await speechLinks(owner, id)).get(id);
  if (!pbx) return;
  const call = await prisma.call.findUnique({
    where: { id },
    select: {
      mauticContactId: true,
      projectId: true,
      direction: true,
      callerNumber: true,
      destinationNumber: true,
    },
  });
  if (!call || call.direction !== pbx.direction) return;
  const key = numberKey(
    call.direction === "inbound" ? call.callerNumber : call.destinationNumber,
  );
  if (!key) return;
  const rows = await prisma.$queryRaw<
    Identity[]
  >`SELECT contact_id, restricted, IF((phone_key=${key} AND phone_valid=1) OR (mobile_key=${key} AND mobile_valid=1),1,0) AS valid FROM dv_profile_identity WHERE phone_key=${key} OR mobile_key=${key} LIMIT 2`;
  if (
    call.mauticContactId === null
      ? rows.length !== 0
      : resolveCaller(rows, call.mauticContactId) !== call.mauticContactId
  )
    return;
  const note = await automaticNote(pbx, owner);
  if (!note) return;
  const view = conceptView(note.note);
  if (!view) return;
  const { parts } = view;
  const version = digest(
    JSON.stringify([
      pbx.id,
      id,
      call.mauticContactId,
      call.projectId,
      note.note,
    ]),
  );
  return {
    key: prefix + digest(pbx.id),
    version,
    direction: pbx.direction,
    followup: !!parts.next,
    uncertain: !!parts.check,
    reviewer: digest(user),
    format: view.topic
      ? "profiel-20261225"
      : view.history
        ? "direct-met-historie"
        : "direct",
    linked: !!call.mauticContactId,
    note: digest(note.note),
  };
}
export async function GET(req: Request) {
  const s = await source(req);
  if (!s) return reply(null, 404);
  const row = await prisma.appSetting.findUnique({ where: { key: s.key } });
  const item = row?.value as Feedback | undefined;
  return reply({
    version: s.version,
    linked: s.linked,
    note: s.note,
    rating: item?.version === s.version ? item.rating : null,
    revision: row?.updatedAt.toISOString() ?? null,
  });
}
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== "https://kantoor.devreemakelaardij.nl" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return reply(null, 403);
  const data = await req.json().catch(() => null);
  if (!isRating(data?.rating)) return reply(null, 400);
  const s = await source(req);
  if (!s || s.version !== data.version) return reply(null, 409);
  const { key, version, direction, followup, uncertain, reviewer } = s;
  const value: Feedback = {
    version,
    direction,
    followup,
    uncertain,
    reviewer,
    linked: s.linked,
    format: s.format,
    rating: data.rating,
    at: new Date().toISOString(),
  };
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const old = await tx.appSetting.findUnique({ where: { key } });
        const last = old?.value as Feedback | undefined;
        if (last?.version === version && last.rating === value.rating)
          return old;
        if ((old?.updatedAt.toISOString() ?? null) !== data.revision)
          return null;
        if (old) {
          await tx.appSetting.create({
            data: {
              key:
                prefix + "history:" + digest(key + old.updatedAt.toISOString()),
              value: last!,
            },
          });
          const changed = await tx.appSetting.updateMany({
            where: { id: old.id, updatedAt: old.updatedAt },
            data: { value },
          });
          if (changed.count !== 1) throw Error("conflict");
        } else await tx.appSetting.create({ data: { key, value } });
        const read = await tx.appSetting.findUniqueOrThrow({ where: { key } });
        const saved = read.value as Feedback;
        if (saved.version !== version || saved.rating !== value.rating)
          throw Error("controle");
        return read;
      },
      { isolationLevel: "Serializable" },
    );
    return result
      ? reply({
          rating: value.rating,
          revision: result.updatedAt.toISOString(),
        })
      : reply(null, 409);
  } catch {
    return reply(null, 409);
  }
}
