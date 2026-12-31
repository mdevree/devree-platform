import { getContactFull } from "@/lib/mautic";
import { prisma } from "@/lib/prisma";
import { dayOf } from "@/lib/werkdag/core";
import {
  identity,
  response,
  rows,
  meetings,
  timeline,
} from "@/lib/werkdag/store";
import { MELVIN_EMPLOYEE } from "@/lib/pbx/availability";
import {
  currentAppointments,
  nextSlot,
  lastMac,
  snapshot,
  viewerName,
} from "@/lib/werkdag/live";

async function upcoming(now: number) {
  // Indexed start time continues across midnight. A planner block isn't a visit.
  const batch = 16;
  let cursor: string | undefined;
  let pending: ReturnType<typeof nextSlot> = null;
  for (;;) {
    const events = await prisma.agendaAfspraak.findMany({
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      where: {
        employeeEmployeeid: MELVIN_EMPLOYEE,
        agstatus: "Definitief",
        aginactive: false,
        agallday: false,
        agbegin: { gt: new Date(now) },
        agend: { gt: prisma.agendaAfspraak.fields.agbegin },
        OR: [
          { agtype: null },
          {
            NOT: [
              { agtype: { startsWith: "Ter info" } },
              { agtype: { contains: "Bezichtigingsblok" } },
              { agtype: { startsWith: "Blokkade" } },
            ],
          },
        ],
        appointmentConfirmations: {
          none: { status: { in: ["cancelled", "cancel_requested"] } },
        },
      },
      orderBy: [{ agbegin: "asc" }, { id: "asc" }],
      select: { id: true, agbegin: true, agend: true, agtype: true },
      take: batch,
    });
    const result = nextSlot(events, now);
    if (pending && result)
      return result.start === pending.start
        ? { start: pending.start, kind: "multiple" }
        : pending;
    const last = events.at(-1);
    if (!last || events.length < batch || last.id === cursor)
      return pending ?? result;
    if (
      result &&
      (result.kind === "multiple" || result.start !== last.agbegin?.getTime())
    )
      return result;
    // A second meeting at the very same time can be on the next page.
    pending = pending ?? result;
    if (pending && pending.start !== last.agbegin?.getTime()) return pending;
    cursor = last.id;
  }
}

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
  const currentCard = snapshot(now, track, visits, data, focus, project?.type);
  const next =
    req.headers.get("X-Werkdag-Agenda") === "1"
      ? await upcoming(now).catch(() => null)
      : null;
  const card = next
    ? {
        ...currentCard,
        next,
        validUntil: Math.min(currentCard.validUntil, next.start),
      }
    : currentCard;
  if (card.kind !== "viewing" || !["appointment", "plan"].includes(card.mode))
    return response(card);
  // Recheck the appointment itself. A property or a nearby meeting is never an identity source.
  const currentVisits = currentAppointments(visits, now);
  if (currentVisits.length !== 1) return response(card);
  const a = currentVisits[0];
  const row = await prisma.agendaAfspraak.findFirst({
    where: {
      id: a.id,
      agtype: a.name,
      employeeEmployeeid: MELVIN_EMPLOYEE,
      agstatus: "Definitief",
      aginactive: false,
      agallday: false,
      agbegin: new Date(a.start),
      agend: new Date(a.end),
      aglocation: a.address || null,
      projectId: a.project || null,
    },
    select: {
      contactNaam: true,
      mauticContactId: true,
      enrichmentStatus: true,
      lead: { select: { naam: true, mauticContactId: true } },
      project: {
        select: {
          type: true,
          mauticContactId: true,
          contacts: { select: { mauticContactId: true } },
        },
      },
      appointmentConfirmations: {
        select: { status: true, mauticContactId: true },
      },
    },
  });
  if (!row?.mauticContactId || row.enrichmentStatus === "no_contact")
    return response(card);
  const restricted = await prisma.$queryRaw<
    { restricted: number }[]
  >`SELECT restricted FROM dv_profile_identity WHERE contact_id=${row.mauticContactId} LIMIT 2`;
  if (restricted.length !== 1 || Number(restricted[0].restricted) !== 0)
    return response(card);
  if (!row.contactNaam?.trim() && !row.lead?.naam) {
    const contact = await getContactFull(
      row.mauticContactId,
      AbortSignal.timeout(2500),
    ).catch(() => null);
    if (contact?.id === row.mauticContactId)
      row.contactNaam = [contact.firstname, contact.lastname]
        .filter(Boolean)
        .join(" ");
  }
  const viewer = viewerName(row, false);
  return response({ ...card, viewer });
}
