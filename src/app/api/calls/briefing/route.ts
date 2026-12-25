import { speechAccess } from "@/lib/pbx/spraakView";
import { conceptView } from "@/lib/profile/review";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deskAllowed, webPhoneAllowed } from "@/lib/pbx/phone";
import { officeCallKey } from "@/lib/officeCall";
import { CHECK, SWEEP_KEY } from "@/lib/zoekerProtocol";
import {
  numberKey,
  ringing,
  resolveCaller,
  renderBriefing,
  type Identity,
} from "@/lib/profile/briefing";

const reply = (
  lines: string[] = [],
  status = 200,
  contactId?: number,
  shared = false,
  hasContext = false,
  detail?: { next: string; check: string; wish: string; when: string },
) =>
  Response.json(
    { lines, contactId, shared, hasContext, detail },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
export async function GET(req: Request) {
  const id = (await auth())?.user?.id;
  if (
    !id ||
    !(
      webPhoneAllowed(id, process.env.WEBPHONE_USER_ID) ||
      deskAllowed(id, process.env.WEBPHONE_DESK_USER_IDS)
    )
  )
    return reply([], 403);
  const callId = new URL(req.url).searchParams.get("callId") || "";
  const ring = ringing.current(callId);
  if (!ring) return reply([], 404);
  const user = await prisma.user.findUnique({
    where: { id },
    select: { active: true, role: true },
  });
  if (
    !user?.active ||
    !["manager", "makelaar", "binnendienst", "makelaar & taxateur"].includes(
      user.role.toLowerCase(),
    )
  )
    return reply([], 403);
  const key = numberKey(ring.callerNumber),
    office = officeCallKey(
      "inbound",
      ring.callerNumber,
      ring.destinationNumber,
    );
  if (!key || !office) return reply();
  try {
    const [route, rows] = await Promise.all([
      prisma.appSetting.findUnique({
        where: { key: office },
        select: { value: true },
      }),
      prisma.$queryRaw<
        Identity[]
      >`SELECT contact_id, restricted, IF((phone_key=${key} AND phone_valid=1) OR (mobile_key=${key} AND mobile_valid=1),1,0) AS valid FROM dv_profile_identity WHERE phone_key=${key} OR mobile_key=${key} LIMIT 2`,
    ]);
    if (route?.value === true || ringing.current(callId) !== ring)
      return reply();
    const contact = resolveCaller(rows);
    if (contact === "shared")
      return reply(
        ["Meerdere klantkaarten. Controleer wie er belt."],
        200,
        undefined,
        true,
      );
    if (contact === "unknown") return reply();
    const now = new Date(),
      day = 86400000;
    const base = { mauticContactId: contact };
    const meeting = {
      ...base,
      aginactive: false,
      agstatus: "Definitief",
      agallday: false,
      agtype: {
        in: [
          "Bezichtiging",
          "Aankoop bezichtiging",
          "Taxatie",
          "Inspectie",
          "Verkoopgesprek",
        ],
      },
    };
    const select = { agtype: true, agbegin: true };
    const recent = {
      gte: new Date(+now - 30 * day),
      lt: new Date(ring.timestamp),
    };
    const detail = new URL(req.url).searchParams.get("detail") === "1";
    const [upcoming, previous, call, wa, search, mail] = await Promise.all([
      prisma.agendaAfspraak.findFirst({
        where: {
          ...meeting,
          agbegin: { gte: now, lt: new Date(+now + 30 * day) },
        },
        select,
        orderBy: { agbegin: "asc" },
      }),
      prisma.agendaAfspraak.findFirst({
        where: { ...meeting, agbegin: recent },
        select,
        orderBy: { agbegin: "desc" },
      }),
      prisma.call.findFirst({
        where: {
          ...base,
          timestamp: recent,
          status: "ended",
          reason: { in: ["completed", "answered"] },
          callId: { not: callId },
        },
        select: {
          id: true,
          timestamp: true,
          projectId: true,
          direction: true,
          callerNumber: true,
          destinationNumber: true,
        },
        orderBy: { timestamp: "desc" },
      }),
      prisma.waMessage.findFirst({
        where: {
          conversation: {
            ...base,
            waPhone:
              "31" +
              ring.callerNumber.replace(/[^0-9]/g, "").slice(-9) +
              "@s.whatsapp.net",
          },
          direction: "INBOUND",
          evolutionMsgId: { not: null },
          NOT: { evolutionMsgId: "" },
          createdAt: recent,
        },
        select: { createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.realworksSearcher.findMany({
        where: {
          ...base,
          type: "BUYING",
          status: "LOPEND",
          lastSyncedAt: { gte: new Date(+now - day) },
        },
        select: { id: true, searcherId: true },
        take: 2,
      }),
      prisma.$queryRaw<
        { happened: Date }[]
      >`SELECT happened FROM dv_profile_mail WHERE contact_id=${contact} LIMIT 1`.catch(
        () => [],
      ),
    ]);
    const sameNumber =
      call &&
      numberKey(
        call.direction === "inbound"
          ? call.callerNumber
          : call.destinationNumber,
      ) === key;
    type Summary = {
      topic: string;
      needs_check: number | bigint;
      note?: string;
      destinationUser?: string;
    };
    const summaries =
      call && sameNumber
        ? await (
            detail
              ? prisma.$queryRaw<
                  Summary[]
                >`SELECT r.topic,r.needs_check,n.note,c.destinationUser FROM dv_reviewed_calls r JOIN pbx_events p ON p.id=CONCAT('spraak/201/v1/',r.call_ref) JOIN calls c ON c.id=p.callId JOIN call_notes n ON n.id=CONCAT(c.id,'-note') WHERE r.contact_id=${contact} AND r.call_ref=${call.id} LIMIT 2`
              : prisma.$queryRaw<
                  Summary[]
                >`SELECT topic,needs_check FROM dv_reviewed_calls WHERE contact_id=${contact} AND call_ref=${call.id} LIMIT 2`
          ).catch(() => [])
        : [];
    const summary = summaries.length === 1 ? summaries[0] : null;
    let searching = false;
    if (search.length === 1) {
      const [check, sweep] = await Promise.all([
        prisma.appSetting.findUnique({
          where: { key: CHECK + search[0].id },
          select: { id: true },
        }),
        prisma.appSetting.findUnique({
          where: { key: SWEEP_KEY },
          select: { value: true },
        }),
      ]);
      const state = sweep?.value as
        | { reviewIds?: string[]; lastReviewIds?: string[] }
        | undefined;
      searching =
        !check &&
        !!state &&
        ![...(state.reviewIds || []), ...(state.lastReviewIds || [])].includes(
          search[0].searcherId,
        );
    }
    const access = detail ? await speechAccess(id, true) : null;
    const stored = await prisma.call.findUnique({
      where: { callId },
      select: {
        direction: true,
        status: true,
        callerNumber: true,
        mauticContactId: true,
        projectId: true,
      },
    });
    if (
      ringing.current(callId) !== ring ||
      (stored &&
        (stored.direction !== "inbound" ||
          stored.status === "ended" ||
          numberKey(stored.callerNumber) !== key ||
          (stored.mauticContactId !== contact && stored.status !== "unknown")))
    )
      return reply();
    const consistentProject =
      !!call &&
      (!stored ? !call.projectId : stored.projectId === call.projectId);
    const parsed =
      consistentProject &&
      detail &&
      summary?.note &&
      access?.shared &&
      access.shared === summary.destinationUser &&
      stored?.mauticContactId === contact
        ? conceptView(summary.note)
        : null;
    if (detail && (!parsed || !call)) return reply([], 404);
    return reply(
      renderBriefing({
        mail:
          mail[0]?.happened instanceof Date && mail[0].happened < recent.lt
            ? mail[0].happened
            : null,
        reviewed:
          consistentProject && summary
            ? { topic: summary.topic, check: Number(summary.needs_check) === 1 }
            : null,
        upcoming,
        previous,
        searching,
        restricted: Number(rows[0].restricted) === 1,
        lastMessage: wa?.createdAt ?? null,
        lastCall: call?.timestamp ?? null,
      }),
      200,
      contact,
      false,
      !!summary && consistentProject,
      parsed && call
        ? {
            when: call.timestamp.toISOString(),
            next: parsed.parts.next,
            check: parsed.parts.check,
            wish: parsed.wish,
          }
        : undefined,
    );
  } catch {
    return reply([], 503);
  }
}
