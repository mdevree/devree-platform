import { prisma } from "./prisma";
import { visiblePurposes, isViewing } from "./office/draft";
import { heldAppointments } from "./office/hold";
import { whatsappDraftPath } from "./whatsappDraftLinks";
import {
  canEditOfficeFollowup,
  officeFollowupInclude,
  officeFollowupOpenWhere,
} from "./whatsappOfficeFollowup";
import { activeOpportunityIds } from "./activeOpportunities";

export type Werkregel = {
  href: string;
  wie: string;
  soort: string;
  reden: string;
  tijd: Date;
  check: boolean;
  opdracht?: string;
};
export function conceptStap(status: string, delivery?: string | null) {
  if (
    [status, delivery].some(
      (v) => v === "sending" || v === "uncertain" || v === "failed",
    )
  )
    return "Controleer eerst de afleverstatus. Niet opnieuw versturen.";
  if (status === "approved")
    return "Goedgekeurd, nog niet verzonden. Controleer de laatste reactie.";
  return "Controleer ontvanger, actuele afspraken en inhoud.";
}
export async function leesConcepten(email: string, office: boolean) {
  const [drafts, replies, reviews] = await Promise.all([
    prisma.followUpDraft.findMany({
      where: {
        AND: [
          visiblePurposes(email),
          {
            sentAt: null,
            waMessageId: null,
            OR: [
              ...(office ? [officeFollowupOpenWhere] : []),
              {
                channel: "email",
                status: {
                  in: ["draft", "approved", "failed", "sending", "uncertain"],
                },
              },
            ],
          },
        ],
      },
      include: officeFollowupInclude,
      orderBy: { updatedAt: "desc" },
    }),
    office
      ? prisma.waReplyDraft.findMany({
          where: {
            account: "office",
            ownerUserId: null,
            sentAt: null,
            providerMessageId: null,
            OR: [
              { status: { in: ["ready", "failed"] }, body: { not: null } },
              { status: { in: ["sending", "uncertain"] } },
            ],
          },
          select: {
            id: true,
            recipientName: true,
            status: true,
            updatedAt: true,
          },
        })
      : [],
    prisma.officeReview.findMany({
      where: {
        kind: { notIn: ["feedback", "origin"] },
        state: { in: ["open", "controle"] },
        body: { not: "" },
      },
      select: { id: true, title: true, updatedAt: true, state: true },
    }),
  ]);
  const held = await heldAppointments(prisma, drafts);
  const data: Werkregel[] = [];
  for (const d of drafts) {
    const isWa = d.channel === "whatsapp";
    const onzeker =
      ["sending", "uncertain", "failed"].includes(d.status) ||
      ["sending", "uncertain", "failed"].includes(
        d.housingDelivery?.state || "",
      );
    if (
      !onzeker &&
      ((isViewing(d.purpose) &&
        d.agendaAfspraakId &&
        held.has(d.agendaAfspraakId)) ||
        (isWa && !canEditOfficeFollowup(d)))
    )
      continue;
    if (!onzeker && !d.body.trim()) continue;
    data.push({
      wie: d.recipientName || "Ontvanger controleren",
      soort:
        (isWa ? "WhatsApp" : "E-mail") +
        (isViewing(d.purpose)
          ? " · bezichtiging"
          : d.purpose === "zoekmelding"
            ? " · woningmelding"
            : " · opvolging"),
      reden: conceptStap(d.status, d.housingDelivery?.state),
      tijd: d.updatedAt,
      check: onzeker,
      href: isWa
        ? whatsappDraftPath("followup-" + d.id)
        : "/digitale-medewerker?tab=concepten&draft=" +
          encodeURIComponent(d.id) +
          "#concept-" +
          encodeURIComponent(d.id),
    });
  }
  for (const d of replies)
    data.push({
      wie: d.recipientName || "Ontvanger controleren",
      soort: "WhatsApp · zakelijk antwoord",
      reden: conceptStap(d.status),
      tijd: d.updatedAt,
      check: d.status !== "ready",
      href: whatsappDraftPath("reply-" + d.id),
    });
  for (const d of reviews)
    data.push({
      wie: d.title,
      soort: "Interne opvolging",
      reden: "Beoordeel de aanleiding en het voorstel in Opvolging.",
      tijd: d.updatedAt,
      check: d.state === "controle",
      href: "/opvolging?id=" + encodeURIComponent(d.id),
    });
  return data.sort(
    (a, b) =>
      Number(b.check) - Number(a.check) || a.tijd.getTime() - b.tijd.getTime(),
  );
}

export async function leesKansen() {
  // Zelfde selectie als Kansen. Geen herberekening, taak, concept of externe oproep.
  const ids = await activeOpportunityIds();
  if (!ids.length) return [];
  const items = await prisma.actionOpportunity.findMany({
    where: {
      id: { in: ids },
      sourceType: "realworks_object_match",
      status: "open",
      taskId: null,
      draftStatus: null,
    },
    select: {
      id: true,
      sourceKey: true,
      mauticContactId: true,
      realworksSearcherId: true,
      contactName: true,
      objectAddress: true,
      objectCity: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  const people = items.flatMap((d) =>
    d.mauticContactId ? [d.mauticContactId] : [],
  );
  if (!people.length) return [];
  const [doubts, sources, replies, reviews] = await Promise.all([
    prisma.followUpDraft.findMany({
      where: {
        mauticContactId: { in: people },
        OR: [
          { status: { in: ["sending", "uncertain", "failed"] } },
          {
            housingDelivery: {
              is: { state: { in: ["sending", "uncertain", "failed"] } },
            },
          },
        ],
      },
      select: { mauticContactId: true },
    }),
    prisma.realworksSearcher.findMany({
      where: {
        mauticContactId: { in: people },
        status: "LOPEND",
        type: "BUYING",
      },
      select: {
        id: true,
        updatedAt: true,
        searcherId: true,
        mauticContactId: true,
        clientName: true,
      },
    }),
    prisma.waReplyDraft.findMany({
      where: {
        account: "office",
        ownerUserId: null,
        mauticContactId: { in: people },
        status: { in: ["pending", "ready", "failed", "uncertain", "sending"] },
      },
      select: { mauticContactId: true },
    }),
    prisma.officeReview.findMany({
      where: {
        contactId: { in: people },
        state: { in: ["open", "controle", "rust", "wachten"] },
      },
      select: { contactId: true },
    }),
  ]);
  const skip = new Set([
    ...doubts.map((x) => x.mauticContactId),
    ...replies.map((x) => x.mauticContactId),
    ...reviews.map((x) => x.contactId),
  ]);
  return items
    .flatMap((o) => {
      const source = sources.find(
        (s) =>
          s.searcherId === o.realworksSearcherId &&
          s.mauticContactId === o.mauticContactId,
      );
      return source && source.clientName
        ? [
            {
              ...o,
              naam: source.clientName,
              opdracht: source.id + "." + source.updatedAt.getTime(),
            },
          ]
        : [];
    })
    .filter(
      (o) =>
        o.mauticContactId && !skip.has(o.mauticContactId) && o.objectAddress,
    )
    .slice(0, 5)
    .map((o) => ({
      wie: o.naam,
      opdracht: o.opdracht,
      soort: o.sourceKey.endsWith(":price_changed")
        ? "Vraagprijs gewijzigd"
        : "Nieuw aanbod",
      reden: [o.objectAddress, o.objectCity].filter(Boolean).join(", "),
      tijd: o.createdAt,
      check: false,
      href: "/kansen?kans=" + encodeURIComponent(o.id),
    }));
}
