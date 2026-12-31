import { workWindow, type WindowStamp } from "./mac";
import { knownAddress } from "./visits";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { deskAllowed } from "@/lib/pbx/phone";
import { MELVIN_EMPLOYEE } from "@/lib/pbx/availability";
import { amsterdamTime } from "@/lib/pbx/core";
import {
  dayOf,
  ownerAllowed,
  quietUntil,
  type Point,
  type Track,
  type Visit,
  type StoreRow,
} from "./core";
type DB = Prisma.TransactionClient;
export const response = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export function isPost(req: Request) {
  const url = new URL(process.env.NEXTAUTH_URL || req.url);
  return (
    req.headers.get("x-werkdag") === "1" &&
    req.headers.get("origin") === url.origin &&
    req.headers.get("content-type")?.split(";")[0] === "application/json"
  );
}
export async function identity(allowDesk = false) {
  const session = await auth();
  const id = session?.user?.id,
    owner = process.env.WEBPHONE_USER_ID;
  if (!id || !owner) return;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { active: true },
  });
  if (ownerAllowed(id, owner, !!user?.active))
    return {
      owner,
      desk: "",
      push: session?.pushSessionId,
      expiry: session?.expires,
    };
  if (
    !allowDesk ||
    !user?.active ||
    !deskAllowed(id, process.env.WEBPHONE_DESK_USER_IDS)
  )
    return;
  const config = await prisma.appSetting.findUnique({
    where: { key: "pbx.click.users" },
  });
  const map = config?.value as Record<string, string> | undefined;
  if (
    map?.["602"] !== owner ||
    !map["604"] ||
    !map["605"] ||
    new Set(Object.values(map)).size < 3
  )
    return;
  const desk = map["604"] === id ? "Anja" : map["605"] === id ? "Trudie" : "";
  if (desk) return { owner, desk, push: undefined, expiry: undefined };
}
export function unpack<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}
export async function rows(owner: string, day: string, db: DB = prisma) {
  const result = await db.$queryRaw<
    StoreRow[]
  >`SELECT ref,kind,payload FROM workday_entries WHERE owner=${owner} AND day=${day} ORDER BY ref`;
  return result.map((r) => ({ ...r, payload: unpack<unknown>(r.payload) }));
}
export async function put(
  owner: string,
  day: string,
  kind: string,
  ref: string,
  payload: unknown,
  db: DB = prisma,
) {
  const data = JSON.stringify(payload);
  await db.$executeRaw`INSERT INTO workday_entries(owner,ref,day,kind,payload) VALUES(${owner},${ref},${day},${kind},${data}) ON DUPLICATE KEY UPDATE payload=${data},day=${day}`;
}
export async function get<T>(
  owner: string,
  ref: string,
  db: DB = prisma,
  lock = false,
) {
  const records = await db.$queryRaw<
    { payload: unknown }[]
  >`SELECT payload FROM workday_entries WHERE owner=${owner} AND ref=${ref} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  return records.length ? unpack<T>(records[0].payload) : undefined;
}
export async function meetings(day: string) {
  const list = await prisma.agendaAfspraak.findMany({
    where: {
      employeeEmployeeid: MELVIN_EMPLOYEE,
      aginactive: false,
      agallday: false,
      agstatus: "Definitief",
      agbegin: { gte: amsterdamTime(day, 0), lt: amsterdamTime(day, 1440) },
    },
    orderBy: { agbegin: "asc" },
    select: {
      id: true,
      agtype: true,
      agbegin: true,
      agend: true,
      aglocation: true,
      projectId: true,
      mauticContactId: true,
    },
  });
  return Promise.all(
    list.map(async (a) => ({
      ...a,
      geo:
        a.aglocation && a.projectId
          ? await knownAddress(a.projectId, a.aglocation)
          : undefined,
    })),
  );
}
export function timeline(
  data: StoreRow[],
  agenda: Awaited<ReturnType<typeof meetings>>,
  now: number,
) {
  const tracks = data
    .filter((r) => r.kind === "track")
    .map((r) => r.payload as Track);
  const points = tracks.flatMap((t) => t.points);
  const visits: Visit[] = agenda.flatMap((a) => {
    if (
      !a.agbegin ||
      !a.agend ||
      a.agend <= a.agbegin ||
      /^ter info/i.test(a.agtype || "")
    )
      return [];
    const name = a.agtype || "Afspraak",
      address = a.aglocation || "";
    const pref = data.find((r) => r.ref === "visit:" + a.id)?.payload as
      { pin?: Point; skip?: boolean; address: string } | undefined;
    const external =
      /^(bezichtiging( \(planner\))?|2e bezichtiging|aankoop bezichtiging|taxatie|inspectie|verkoopgesprek)$/i.test(
        name,
      ) &&
      /\d/.test(address) &&
      !/(kantoor|teams|zoom|online|telefonisch)/i.test(address);
    return [
      {
        id: a.id,
        name,
        project: a.projectId || "",
        address,
        start: +a.agbegin,
        end: +a.agend,
        external,
        pin: a.geo,
        ...(pref?.address === address
          ? { pin: pref.pin ?? a.geo, skip: pref.skip }
          : {}),
      },
    ];
  });
  const focus =
    (data.find((r) => r.kind === "focus")?.payload as { until: number })
      ?.until || 0;
  const enabled =
    (data.find((r) => r.kind === "enabled")?.payload as { active: boolean })
      ?.active || false;
  const until = quietUntil(now, focus, enabled ? visits : [], points);
  return { tracks, visits, focus, until, automatic: enabled };
}
export async function stateNow(owner: string, now: number) {
  const day = dayOf(now);
  const [auto, manual] = await Promise.all([
    get<{ active: boolean }>(owner, "auto:" + day),
    get<{ until: number }>(owner, "focus:" + day),
  ]);
  if (!auto?.active)
    return { until: manual && manual.until > now ? manual.until : 0 };
  const [data, agenda] = await Promise.all([rows(owner, day), meetings(day)]);
  return timeline(data, agenda, now);
}

// Use the owner/day/kind index. Only read the segment times, not GPS samples.
export async function readWorkStamps(
  owner: string,
  day: string,
  db: DB = prisma,
  lock = false,
): Promise<WindowStamp[]> {
  const times = await db.$queryRaw<
    { kind: string; began: string; expires: string; stopped: string | null }[]
  >`
    SELECT kind, JSON_UNQUOTE(JSON_EXTRACT(payload,'$.start')) AS began,
           JSON_UNQUOTE(JSON_EXTRACT(payload,'$.limit')) AS expires,
           JSON_UNQUOTE(JSON_EXTRACT(payload,'$.end')) AS stopped
    FROM workday_entries
    WHERE owner=${owner} AND day=${day} AND kind IN ('track','desktop')
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  return times.map((t) => ({
    start: Number(t.began),
    limit: Number(t.expires),
    end: t.stopped == null ? undefined : Number(t.stopped),
    desktop: t.kind === "desktop",
  }));
}

export async function currentWorkWindow(
  owner: string,
  day: string,
  db: DB = prisma,
  lock = false,
) {
  const stamps = await readWorkStamps(owner, day, db, lock);
  const now = Date.now();
  return day === dayOf(now) ? workWindow(stamps, now) : null;
}
