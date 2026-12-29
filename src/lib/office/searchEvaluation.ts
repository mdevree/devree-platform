import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { mapMauticContactFull, newsletterMautic } from "../mautic";
import { history } from "../profile/serviceContext";
import { serviceMail } from "../profile/serviceHistory";
import { matchReply } from "../profile/searchFeedback";
import { followPrefix } from "./searchCheck";
import { DAY } from "./moveRules";
import {
  snapshot,
  outcome,
  prefix,
  windowMs,
  type Baseline,
  type Reply,
} from "./searchMetrics";

export const primarySearch = {
  kind: "zoekadvies",
  NOT: { sourceKey: { startsWith: followPrefix } },
};
export type Measurement = ReturnType<typeof outcome> & {
  sent: number;
  checked: number;
  signalAt: number;
  possible: boolean;
  meeting: boolean;
  assignment: boolean;
  failed: boolean;
  complete: boolean;
};

export async function saveBaseline(
  id: string,
  c: Parameters<typeof snapshot>[0],
) {
  const key = prefix + "base:" + id;
  const { base } = snapshot(c);
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: base },
    update: {},
  });
}

// Retain an exact reply link only for an acknowledged search message in this chat.
export async function linkQuote(
  inbound: string,
  quoted: string,
  conversationId: string,
  occurredAt: Date,
) {
  const sent = await prisma.waMessage.findUnique({
    where: { evolutionMsgId: quoted },
    select: {
      id: true,
      conversationId: true,
      direction: true,
      createdAt: true,
    },
  });
  if (
    !sent ||
    sent.direction !== "OUTBOUND" ||
    sent.conversationId !== conversationId ||
    occurredAt <= sent.createdAt ||
    +occurredAt > +sent.createdAt + windowMs
  )
    return;
  const receipt = await prisma.officeChange.findFirst({
    where: {
      domain: "opvolging",
      source: "WhatsApp/" + sent.id,
      action: "verzonden",
    },
    select: { recordId: true },
  });
  if (!receipt) return;
  const row = await prisma.officeReview.findFirst({
    where: { ...primarySearch, id: receipt.recordId, state: "verzonden" },
    select: { id: true },
  });
  if (!row) return;
  const key = prefix + "quote:" + inbound;
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: { id: sent.id, at: +occurredAt } },
    update: {},
  });
}

type Send = {
  id: string;
  contactId: number | null;
  updatedAt: Date;
  body: string;
  title: string;
};
export async function measure(
  row: Send,
  now: number,
  signalAt: number,
  before: Baseline | null,
) {
  const id = row.contactId!,
    sent = +row.updatedAt,
    end = sent + windowMs;
  const period = { gt: row.updatedAt, lte: new Date(Math.min(end, now)) };
  const { contact } = await newsletterMautic<{
    contact: Record<string, unknown>;
  }>("/api/contacts/" + id);
  const c = mapMauticContactFull(contact);
  if (c.id !== id || !c.email) throw Error("Geen bevestigd profiel");
  const current = snapshot(c);
  const email = row.title.endsWith(" · E-mail");
  const [sends, meeting, projects, receipt, messages] = await Promise.all([
    prisma.officeReview.findMany({
      where: {
        ...primarySearch,
        contactId: id,
        state: "verzonden",
        updatedAt: { gte: new Date(sent - 30 * DAY), lte: period.lte },
      },
      select: { id: true, title: true, body: true, updatedAt: true },
    }),
    prisma.agendaAfspraak.findFirst({
      where: {
        mauticContactId: id,
        createdAt: period,
        agbegin: { gt: row.updatedAt },
        aginactive: false,
        agstatus: "Definitief",
      },
      select: { id: true },
    }),
    prisma.project.findMany({
      where: {
        type: "AANKOOP",
        cancelledAt: null,
        projectStatus: {
          in: [
            "OTD_ONDERTEKEND",
            "ACTIEF",
            "KOOPAKTE",
            "GEPASSEERD",
            "AFGEROND",
          ],
        },
        OR: [
          { mauticContactId: id },
          {
            contacts: {
              some: {
                mauticContactId: id,
                role: "opdrachtgever",
                addedAt: { lte: period.lte },
              },
            },
          },
        ],
      },
      select: { id: true, createdAt: true },
    }),
    prisma.officeChange.findFirst({
      where: { domain: "opvolging", recordId: row.id, action: "verzonden" },
      select: { source: true },
    }),
    prisma.waMessage.findMany({
      where: {
        conversation: { mauticContactId: id },
        direction: "INBOUND",
        createdAt: period,
      },
      select: { id: true, body: true, createdAt: true, conversationId: true },
    }),
  ]);
  const transitions = projects.length
    ? await prisma.officeChange.findMany({
        where: {
          domain: "project",
          recordId: { in: projects.map((p) => p.id) },
          createdAt: period,
        },
        select: { changes: true },
      })
    : [];
  const assignment = transitions.some((c) => {
    const step = (
      c.changes as { projectStatus?: { naar?: string; van?: string } }
    ).projectStatus;
    return (
      step?.naar === "OTD_ONDERTEKEND" ||
      (step?.naar === "ACTIEF" &&
        !!step.van &&
        [
          "LEAD",
          "GESPREK_GEPLAND",
          "OFFERTE_VERSTUURD",
          "OTD_VERSTUURD",
          "MONDELING_AKKOORD",
        ].includes(step.van))
    );
  });
  const replies: Reply[] = [];
  let failed = false,
    possible = false;
  if (email) {
    if (receipt?.source !== "Mautic/21/" + id)
      throw Error("Ontbrekend verzendbewijs");
    const { notes } = await history(id);
    for (const m of serviceMail(notes, c.email, row.updatedAt)) {
      if (m.direction !== "ontvangen" || m.at > period.lte) continue;
      const match = matchReply(
        m,
        notes.find((n) => n.id === m.id)?.text || "",
        sends,
      );
      if (match?.id === row.id)
        replies.push({
          channel: "E-mail",
          id: String(m.id),
          at: +m.at,
          text: m.text,
        });
      else if (!match) possible = true;
    }
    possible ||= messages.length > 0;
  } else {
    if (!receipt?.source?.startsWith("WhatsApp/"))
      throw Error("Ontbrekend verzendbewijs");
    const outbound = await prisma.waMessage.findUnique({
      where: { id: receipt.source.slice(9) },
      select: {
        id: true,
        conversationId: true,
        direction: true,
        deliveryStatus: true,
        body: true,
        conversation: { select: { mauticContactId: true } },
      },
    });
    if (
      !outbound ||
      outbound.direction !== "OUTBOUND" ||
      outbound.conversation.mauticContactId !== id ||
      outbound.body !== row.body
    )
      throw Error("Afwijkende conversatie");
    failed = outbound.deliveryStatus === "FAILED";
    const quotes = await prisma.appSetting.findMany({
      where: { key: { in: messages.map((m) => prefix + "quote:" + m.id) } },
    });
    for (const m of messages) {
      const quoted = quotes.find((q) => q.key === prefix + "quote:" + m.id)
        ?.value as { id: string; at: number } | undefined;
      if (
        !failed &&
        quoted?.id === outbound.id &&
        m.conversationId === outbound.conversationId &&
        quoted.at > sent &&
        quoted.at <= +period.lte
      )
        replies.push({
          channel: "WhatsApp",
          id: m.id,
          at: quoted.at,
          text: m.body,
        });
      else possible = true;
    }
  }
  return {
    sent,
    checked: now,
    signalAt,
    possible,
    meeting: !!meeting,
    assignment: !!assignment,
    failed,
    complete: now >= end + DAY,
    ...outcome(before, current, sent, replies),
  } satisfies Measurement;
}
export function due(
  last: Measurement | undefined,
  sent: number,
  now: number,
  signal: number,
) {
  if (!last || last.sent !== sent) return true;
  if (last.complete) return false;
  return (
    signal !== last.signalAt ||
    now - last.checked >= DAY ||
    (now >= sent + windowMs && last.checked < sent + windowMs) ||
    now >= sent + windowMs + DAY ||
    (last.response !== null &&
      now - last.checked >= 3600000 &&
      now - signal < DAY)
  );
}
export async function evaluateSearch(now = Date.now(), dry = false) {
  const rows = await prisma.officeReview.findMany({
    where: {
      ...primarySearch,
      state: "verzonden",
      contactId: { not: null },
      updatedAt: { gte: new Date(now - 30 * DAY), lte: new Date(now) },
    },
    select: {
      id: true,
      updatedAt: true,
      title: true,
      contactId: true,
      body: true,
    },
    orderBy: { updatedAt: "asc" },
  });
  if (!rows.length) return [];
  const store = await prisma.appSetting.findMany({
    where: {
      key: {
        in: rows.flatMap((r) => [prefix + r.id, prefix + "base:" + r.id]),
      },
    },
  });
  const values = new Map(store.map((s) => [s.key, s.value]));
  const pending = rows.filter(
    (r) => !(values.get(prefix + r.id) as Measurement | undefined)?.complete,
  );
  if (!pending.length) return [];
  const ids = Prisma.join(pending.map((r) => r.contactId!));
  const signals = await prisma.$queryRaw<
    { contact_id: number | bigint; happened: Date }[]
  >`SELECT contact_id,happened FROM dv_profile_mail WHERE contact_id IN (${ids}) UNION ALL SELECT contact_id,happened FROM dv_profile_wa WHERE contact_id IN (${ids})`;
  const retryRows = await prisma.appSetting.findMany({
    where: { key: { in: pending.map((r) => prefix + "retry:" + r.id) } },
  });
  const retry = new Map(retryRows.map((r) => [r.key, Number(r.value)]));
  const results = [];
  const started = Date.now();
  for (const row of pending) {
    if (!dry && (results.length >= 25 || Date.now() - started > 90000)) break;
    const key = prefix + row.id,
      retryKey = prefix + "retry:" + row.id;
    if (!dry && (retry.get(retryKey) ?? 0) > now) continue;
    const signal = Math.max(
      0,
      ...signals
        .filter((s) => Number(s.contact_id) === row.contactId)
        .map((s) => +s.happened),
    );
    const last = values.get(key) as Measurement | undefined;
    if (!due(last, +row.updatedAt, now, signal)) continue;
    try {
      const before = values.get(prefix + "base:" + row.id) as
        | Baseline
        | undefined;
      const value = await measure(row, now, signal, before ?? null);
      if (!dry)
        await prisma.appSetting.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
      if (!dry && retry.has(retryKey))
        await prisma.appSetting.deleteMany({ where: { key: retryKey } });
      results.push(value);
    } catch (error) {
      if (dry)
        console.error(
          error instanceof Error
            ? error.name + " " + error.message.slice(0, 60)
            : "Meetfout",
        );
      if (!dry)
        await prisma.appSetting.upsert({
          where: { key: retryKey },
          create: { key: retryKey, value: now + 6 * 3600000 },
          update: { value: now + 6 * 3600000 },
        });
      results.push(null);
    }
  }
  return results;
}
