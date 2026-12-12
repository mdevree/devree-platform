import {logChange} from "@/lib/office/audit";
import {heldAppointments} from "@/lib/office/hold";
import {auth} from "@/lib/auth";
import {visiblePurposes} from "@/lib/office/draft";
import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { TEAM_PURPOSE } from "@/lib/whatsappTeamDraft";
import { prisma } from "@/lib/prisma";

const ACTIVE_STATUSES = ["draft", "approved", "failed"];
const URL_PATTERN = /https?:\/\/[^\s<>"')]+/g;

type DraftForActivity = {
  id: string;
  body: string;
  links: unknown;
  mauticContactId: number | null;
  createdAt: Date;
};

type ActivityEvent = {
  clickedUrl: string | null;
  rawPayload: unknown;
};

function urlsFromDraft(draft: DraftForActivity) {
  const urls = new Set<string>();
  for (const match of draft.body.matchAll(URL_PATTERN)) {
    urls.add(match[0].replace(/[.,;:!?]+$/, ""));
  }

  if (draft.links && typeof draft.links === "object") {
    const values = Object.values(draft.links as Record<string, unknown>);
    for (const value of values) {
      if (typeof value === "string" && value.startsWith("http")) {
        urls.add(value);
      }
    }
  }

  return [...urls];
}

function rcodeFromDraft(draft: DraftForActivity) {
  if (draft.links && typeof draft.links === "object") {
    const value = (draft.links as Record<string, unknown>).agrcode;
    if (value != null) return String(value);
  }
  const match = draft.body.match(/[?&]rcode=([^&\s]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function normalizeUrl(url: string) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return url.trim().replace(/\/$/, "");
  }
}

function valueHasRcode(value: unknown, rcode: string): boolean {
  if (value == null) return false;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    const text = String(value);
    return text === rcode || text.includes(`rcode=${encodeURIComponent(rcode)}`) || text.includes(`realworks_code";s:${rcode.length}:"${rcode}"`);
  }
  if (Array.isArray(value)) return value.some((item) => valueHasRcode(item, rcode));
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).some((item) => valueHasRcode(item, rcode));
  return false;
}

function eventMatchesDraft(event: ActivityEvent, draft: DraftForActivity) {
  const eventUrl = event.clickedUrl;
  const rcode = rcodeFromDraft(draft);
  if (rcode && valueHasRcode(event.rawPayload, rcode)) return true;
  if (!eventUrl) return false;
  const normalizedEventUrl = normalizeUrl(eventUrl);
  const urls = urlsFromDraft(draft).map(normalizeUrl);
  if (urls.some((url) => normalizedEventUrl === url || normalizedEventUrl.startsWith(`${url}?`) || normalizedEventUrl.startsWith(`${url}&`))) {
    return true;
  }

  return Boolean(rcode && normalizedEventUrl.includes(`rcode=${encodeURIComponent(rcode)}`));
}

function activityUrlFilters(drafts: DraftForActivity[]) {
  const filters: { clickedUrl: { contains: string } }[] = [];
  const seen = new Set<string>();

  for (const draft of drafts) {
    for (const url of urlsFromDraft(draft)) {
      if (!seen.has(url)) {
        filters.push({ clickedUrl: { contains: url } });
        seen.add(url);
      }
      try {
        const cleanUrl = new URL(url);
        cleanUrl.search = "";
        cleanUrl.hash = "";
        const clean = cleanUrl.toString();
        if (!seen.has(clean)) {
          filters.push({ clickedUrl: { contains: clean } });
          seen.add(clean);
        }
      } catch {
        // Keep the raw URL filter above for non-standard values.
      }
    }

    const rcode = rcodeFromDraft(draft);
    if (rcode) {
      const needle = `rcode=${encodeURIComponent(rcode)}`;
      if (!seen.has(needle)) {
        filters.push({ clickedUrl: { contains: needle } });
        seen.add(needle);
      }
    }
  }

  return filters;
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || "active";
  const limit = Math.min(parseInt(searchParams.get("limit") || "100", 10), 200);
  const drafts = await prisma.followUpDraft.findMany({
    where: {AND:[visiblePurposes((await auth())?.user?.email),searchParams.get("id") ? { id: searchParams.get("id")! } :
      status === "alle"
        ? {}
        : status === "active"
        ? { status: { in: ACTIVE_STATUSES } }
        : { status }]},
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  const contactIds = [...new Set(drafts.map((draft) => draft.mauticContactId).filter((id): id is number => id != null))];
  const oldestDraftDate = drafts.length ? drafts.reduce((oldest, draft) => (draft.createdAt < oldest ? draft.createdAt : oldest), drafts[0].createdAt) : null;
  const urlFilters = activityUrlFilters(drafts);
  const events =
    oldestDraftDate && (contactIds.length > 0 || urlFilters.length > 0)
      ? await prisma.mauticEvent.findMany({
          where: {
            eventType: { in: ["page.hit", "email.click"] },
            occurredAt: { gte: oldestDraftDate },
            OR: [
              ...(contactIds.length > 0 ? [{ mauticContactId: { in: contactIds } }] : []),
              ...urlFilters,
            ],
          },
          orderBy: { occurredAt: "desc" },
          take: 500,
        })
      : [];

  const held=await heldAppointments(prisma,drafts);
  const draftsWithActivity = drafts.filter(d=>!d.purpose.startsWith("bezichtiging_followup")||!d.agendaAfspraakId||!held.has(d.agendaAfspraakId)||["uncertain","sending"].includes(d.status)).map((draft) => {
    const matchedEvents = events.filter((event) => eventMatchesDraft(event, draft));
    return {
      ...draft,
      activity: {
        trackedUrls: urlsFromDraft(draft),
        clickCount: matchedEvents.length,
        lastClickedAt: matchedEvents[0]?.occurredAt ?? null,
        lastClickedUrl: matchedEvents[0]?.clickedUrl ?? null,
        eventTypes: [...new Set(matchedEvents.map((event) => event.eventType))],
      },
    };
  });

  return NextResponse.json(draftsWithActivity);
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) {
    return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  }

  const body = await req.json();
  if (body?.purpose === TEAM_PURPOSE) {
    return NextResponse.json({ error: "Gebruik de ingelogde route voor kantoorconcepten." }, { status: 400 });
  }
  if (!body?.channel || !body.body) {
    return NextResponse.json({ error: "channel en body zijn verplicht" }, { status: 400 });
  }

  const actor=(await auth())?.user?.id||"webhook";
  const draft = await prisma.$transaction(async tx=>{
  const item=await tx.followUpDraft.create({
    data: {
      channel: body.channel,
      purpose: body.purpose || "manual",
      aiCallJobId: body.aiCallJobId || null,
      aiCallResultId: body.aiCallResultId || null,
      mauticContactId: body.mauticContactId || null,
      projectId: body.projectId || null,
      recipientName: body.recipientName || null,
      recipientPhone: body.recipientPhone || null,
      recipientEmail: body.recipientEmail || null,
      subject: body.subject || null,
      body: body.body,
      links: body.links || null,
      createdBy: body.createdBy || "manual",
    },
  });

  await logChange(tx,"concept",item.id,actor,"aangemaakt",null,item,item.projectId);
  return item;
  });
  return NextResponse.json(draft, { status: 201 });
}
