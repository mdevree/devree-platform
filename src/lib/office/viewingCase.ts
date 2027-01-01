import { bought, buyerReason } from "./buyer";
import { verifySupply } from "./supply";
import { windowFits } from "./channel";
import type { FollowUpDraft, MoveCase } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "../prisma";
import { Hold, serviceContext } from "../profile/serviceContext";
import { linksIn } from "../whatsappResourceLinks";
import { readViewingNotes } from "../viewingFollowUpContext";
import { audit, clean, revise } from "./caseStore";
import { type Db, logChange } from "./audit";
import { isViewing } from "./draft";
import { DAY, digest } from "./moveRules";
import { Stale } from "./work";

const open = ["draft", "approved", "failed", "sending", "uncertain"];
export const personal = "bezichtiging_followup_persoonlijk";
export const ordinary = "bezichtiging_followup";
export function availableForViewing(c: MoveCase | null, now: Date) {
  if (!c) return true;
  return (
    c.outcome !== "Afmelding" &&
    !c.viewingDraftId &&
    (!c.notBefore || c.notBefore <= now) &&
    (["gesloten", "verzonden"].includes(c.state) ||
      (c.state === "wachten" && !c.feedback && !c.body && c.due > now))
  );
}
export function otherViewing(db: Db, id: number, except?: string) {
  return db.followUpDraft.findFirst({
    where: {
      mauticContactId: id,
      purpose: { in: [ordinary, personal] },
      sentAt: null,
      status: { in: open },
      ...(except ? { id: { not: except } } : {}),
    },
    select: { id: true },
  });
}

export async function planViewing(
  contactId: number,
  phone: string,
  report: string,
  now: Date,
) {
  const c = await prisma.moveCase.findUnique({ where: { contactId } });
  if (!availableForViewing(c, now) || (await otherViewing(prisma, contactId)))
    return null;
  const x = await serviceContext(contactId, { phone }, [], now, c);
  const move = await related(prisma, c);
  return {
    advice: x.advice,
    expected: c?.version ?? null,
    hash: digest([x.hash, report, phone, move]),
    facts: { ...x.facts, ...move },
  };
}

async function related(db: Db, c: MoveCase | null) {
  if (!c) return { aanvragen: [], eerdereMoveMails: [] };
  const emails = await db.moveChange.findMany({
    where: { caseId: c.id, action: "verzonden" },
    orderBy: { version: "desc" },
    take: 3,
    select: { createdAt: true },
  });
  const rows = await pendingSources(db, c);
  return {
    aanvragen: rows.map((r) => ({
      aangevraagd: r.received,
      laatsteVoorkeur: r.moments,
    })),
    eerdereMoveMails: emails.map((e) => e.createdAt),
  };
}

async function pendingSources(db: Db, c: MoveCase) {
  const last = await db.moveChange.findFirst({
    where: {
      caseId: c.id,
      action: {
        in: [
          "verzonden",
          "overslaan",
          "Handmatig Bellen",
          "Handmatig E-mail",
          "Handmatig WhatsApp",
        ],
      },
    },
    orderBy: { version: "desc" },
  });
  return db.moveSource.findMany({
    where: {
      caseId: c.id,
      ...(last ? { createdAt: { gt: last.createdAt } } : {}),
    },
    orderBy: [{ received: "desc" }, { fingerprint: "asc" }],
  });
}

// Reserve the same unique contact row within the original draft transaction.
export async function bindViewing(
  tx: Db,
  d: FollowUpDraft,
  plan: {
    expected: number | null;
    hash: string;
    supply?: string;
    advice?: { channelAdvice: string; adviceReason: string };
  },
  reason: string,
) {
  if (
    !d.mauticContactId ||
    !d.agendaAfspraakId ||
    d.purpose !== ordinary ||
    d.channel !== "whatsapp"
  )
    throw new Stale();
  const c = await tx.moveCase.findUnique({
    where: { contactId: d.mauticContactId },
  });
  const now = new Date();
  if (
    !availableForViewing(c, now) ||
    (c?.version ?? null) !== plan.expected ||
    (await otherViewing(tx, d.mauticContactId, d.id))
  )
    throw new Stale();
  const data = {
    ...clean,
    ...plan.advice,
    outcome: null,
    viewingSupply: plan.supply || null,
    state:
      plan.advice && plan.advice.channelAdvice !== "WhatsApp"
        ? "nakijken"
        : "controle",
    due: now,
    viewingDraftId: d.id,
    viewingVersion: d.updatedAt,
    reason,
    contextHash: plan.hash,
    until: new Date(+now + 2 * DAY),
  };
  if (c) return revise(tx, c, "Kantoor", "WhatsApp voorbereid", data);
  const created = await tx.moveCase.create({
    data: { ...data, id: randomUUID(), contactId: d.mauticContactId },
  });
  await audit(tx, created, "Kantoor", "WhatsApp voorbereid");
  return created;
}
export function matchesViewing(c: MoveCase, d: FollowUpDraft) {
  return (
    !!c.contactId &&
    c.contactId === d.mauticContactId &&
    c.viewingDraftId === d.id &&
    !!c.viewingVersion &&
    +c.viewingVersion === +d.updatedAt &&
    d.channel === "whatsapp" &&
    d.purpose === ordinary &&
    !!d.agendaAfspraakId &&
    !!d.recipientPhone &&
    !d.sentAt
  );
}
export async function original(c: MoveCase) {
  if (!c.viewingDraftId) throw new Stale();
  const d = await prisma.followUpDraft.findUnique({
    where: { id: c.viewingDraftId },
  });
  if (
    !d ||
    !matchesViewing(c, d) ||
    !["draft", "approved", "failed"].includes(d.status)
  )
    throw new Stale();
  return d;
}
export async function viewingContext(c: MoveCase, existing?: FollowUpDraft) {
  const d = existing || (await original(c));
  if (
    !matchesViewing(c, d) ||
    !c.contactId ||
    !d.recipientPhone ||
    !d.agendaAfspraakId ||
    (c.notBefore && c.notBefore > new Date())
  )
    throw new Stale();
  const { viewingSafeToRelease } = await import("./checkViewing");
  if (
    !(await viewingSafeToRelease(d)) ||
    (await otherViewing(prisma, c.contactId, d.id))
  )
    throw new Hold(
      "Controleer de afspraak, contactgeschiedenis en openstaande acties.",
    );
  const a = await prisma.agendaAfspraak.findUniqueOrThrow({
    where: { id: d.agendaAfspraakId },
    select: {
      agbegin: true,
      agobjcode: true,
      project: { select: { woningAdres: true, realworksId: true } },
    },
  });
  if (!a.agbegin) throw new Stale();
  const [x, n, move] = await Promise.all([
    serviceContext(c.contactId, { phone: d.recipientPhone }, [], new Date(), c),
    readViewingNotes(c.contactId, d.agendaAfspraakId, a.agbegin),
    related(prisma, c),
  ]);
  await verifySupply(c.viewingSupply, c.contactId, a, a.agbegin, n.report);
  return {
    d,
    advice: x.advice,
    hash: digest([x.hash, n.report, d.recipientPhone, move]),
    info: {
      kanaal: "whatsapp",
      bezichtiging: a.agbegin,
      verslag: n.report,
      ...x.facts,
      ...move,
    },
    name: d.recipientName || x.name,
    recipient: d.recipientPhone,
  };
}

export function unchangedLinks(before: string, after: string) {
  const links = new Set(linksIn(before));
  return (
    !!after.trim() &&
    after.length <= 10000 &&
    !/[<>{}\u0000-\u0008\u000b-\u001f]/.test(after) &&
    linksIn(after).every((url) => links.has(url))
  );
}

// Also used by both pre-existing mobile/desktop editors. The draft stays the sole editable text.
export async function syncedEdit(
  tx: Db,
  before: FollowUpDraft,
  after: FollowUpDraft,
  actor: string,
  expected?: MoveCase,
  newContext?: { hash: string; reason: string },
) {
  if (before.purpose !== ordinary || before.channel !== "whatsapp") return;
  const c = await tx.moveCase.findUnique({
    where: { viewingDraftId: before.id },
  });
  if (!c && !expected) return;
  if (
    !c ||
    !matchesViewing(c, before) ||
    (expected && expected.version !== c.version) ||
    ["verzenden", "onzeker"].includes(c.state)
  )
    throw new Stale();
  if (after.status === "rejected") return finishViewing(tx, c, actor, false);
  const active =
    !!newContext || (c.state === "controle" && c.until && c.until > new Date());
  return revise(
    tx,
    c,
    actor,
    after.status === "approved" ? "WhatsApp akkoord" : "WhatsApp gewijzigd",
    {
      viewingVersion: after.updatedAt,
      reason: newContext?.reason || c.reason,
      feedback: null,
      state: active
        ? "controle"
        : c.state === "wachten"
          ? "wachten"
          : "nakijken",
      contextHash: newContext?.hash || c.contextHash,
      until: active ? new Date(Date.now() + 2 * DAY) : null,
    },
  );
}

async function finishViewing(
  tx: Db,
  c: MoveCase,
  actor: string,
  sent: boolean,
) {
  const rows = await pendingSources(tx, c);
  const floor = Math.max(Number(c.notBefore), sent ? Date.now() + 14 * DAY : 0);
  const due = new Date(Math.max(Date.now(), floor, ...rows.map((r) => +r.due)));
  await revise(
    tx,
    c,
    actor,
    sent ? "WhatsApp verzonden" : "WhatsApp overgeslagen",
    {
      ...clean,
      viewingSupply: null,
      viewingDraftId: null,
      viewingVersion: null,
      notBefore: floor ? new Date(floor) : null,
      state: rows.length ? "wachten" : sent ? "verzonden" : "gesloten",
      due,
      reason:
        (sent ? "WhatsApp verzonden." : "WhatsApp overgeslagen.") +
        (rows.length
          ? " De Move-aanvraag blijft bewaard voor herbeoordeling."
          : ""),
    },
  );
}

export async function updateOriginal(
  c: MoveCase,
  d: FollowUpDraft,
  actor: string,
  status: "draft" | "approved" | "rejected",
  body: string,
  context?: { hash: string; reason: string },
  manual?: { channel: string; outcome: string } | { purchase: true },
) {
  if (
    !matchesViewing(c, d) ||
    (!unchangedLinks(d.body, body) && status === "draft")
  )
    throw new Stale();
  return prisma.$transaction(async (tx) => {
    const next = await tx.followUpDraft.update({
      where: {
        id: d.id,
        status: d.status,
        updatedAt: d.updatedAt,
        sentAt: null,
      },
      data: {
        body,
        status,
        reviewedBy: status === "draft" ? null : actor,
        reviewedAt: status === "draft" ? null : new Date(),
        updatedAt: new Date(Math.max(Date.now(), +d.updatedAt + 1)),
      },
    });
    await logChange(
      tx,
      "concept",
      d.id,
      actor,
      status,
      d,
      next,
      d.agendaAfspraakId,
    );
    if (manual && "purchase" in manual) {
      if (status !== "rejected") throw new Stale();
      await revise(tx, c, actor, "overslaan", {
        ...clean,
        state: "gesloten",
        outcome: bought,
        reason: buyerReason,
        channelAdvice: null,
        adviceReason: null,
        viewingDraftId: null,
        viewingVersion: null,
        viewingSupply: null,
      });
    } else if (manual && status === "rejected") {
      await revise(tx, c, actor, "Handmatig " + manual.channel, {
        ...clean,
        state: "gesloten",
        outcome: manual.outcome,
        viewingDraftId: null,
        viewingVersion: null,
        viewingSupply: null,
        notBefore: new Date(
          Math.max(Number(c.notBefore), Date.now() + 14 * DAY),
        ),
        reason: "Persoonlijk afgehandeld via " + manual.channel + ".",
      });
    } else await syncedEdit(tx, d, next, actor, c, context);
    return next;
  });
}
// Only existing WhatsApp records qualify. Never grant an e-mail review to a private draft.
function legacyAllowed(c: MoveCase, d: FollowUpDraft) {
  return (
    c.outcome !== "Afmelding" &&
    isViewing(d.purpose) &&
    d.channel === "whatsapp" &&
    !c.viewingDraftId &&
    ["gesloten", "verzonden", "wachten", "nakijken"].includes(c.state) &&
    (!c.notBefore || c.notBefore <= new Date()) &&
    (!c.preferredChannel || c.preferredChannel === "WhatsApp") &&
    windowFits(c, new Date())
  );
}
export async function checkViewingCase(d: FollowUpDraft) {
  if (!d.mauticContactId) return null;
  const c = await prisma.moveCase.findUnique({
    where: { contactId: d.mauticContactId },
  });
  if (!c) return null;
  if (!c.viewingDraftId) {
    if (!legacyAllowed(c, d)) throw new Stale();
    return c;
  }
  if (
    !matchesViewing(c, d) ||
    c.state !== "controle" ||
    !c.until ||
    c.until <= new Date()
  )
    throw new Stale();
  const x = await viewingContext(c, d);
  if (x.advice.channelAdvice !== "WhatsApp" || !windowFits(c, new Date()))
    throw new Stale();
  if (c.contextHash !== x.hash) throw new Stale();
  return c;
}

export async function claimViewing(
  tx: Db,
  d: FollowUpDraft,
  actor: string,
  c: MoveCase | null,
) {
  if (!isViewing(d.purpose) || !d.mauticContactId) return;
  const now = await tx.moveCase.findUnique({
    where: { contactId: d.mauticContactId },
  });
  if (!now && !c) return;
  if (!now || !c || now.version !== c.version || now.id !== c.id)
    throw new Stale();
  if (now.viewingDraftId) {
    if (
      !matchesViewing(now, d) ||
      now.state !== "controle" ||
      !now.until ||
      now.until <= new Date()
    )
      throw new Stale();
    await revise(tx, now, actor, "WhatsApp verzendverzoek", {
      state: "verzenden",
      until: null,
    });
  } else {
    if (!legacyAllowed(now, d)) throw new Stale();
    await revise(tx, now, actor, "Bestaande WhatsApp in behandeling", {
      state: "verzenden",
      viewingDraftId: d.id,
      viewingVersion: d.updatedAt,
      until: null,
    });
  }
}
export async function finishSend(tx: Db, d: FollowUpDraft, actor: string) {
  if (!isViewing(d.purpose)) return;
  const c = await tx.moveCase.findUnique({ where: { viewingDraftId: d.id } });
  if (!c) return;
  if (c.state !== "verzenden") throw new Stale();
  if (d.status === "sent") return finishViewing(tx, c, actor, true);
  if (!c.viewingSupply) {
    await revise(tx, c, actor, "Bestaande verzending controleren", {
      state: d.status === "uncertain" ? "onzeker" : "nakijken",
      viewingDraftId: null,
      viewingVersion: null,
      reason: "Controleer het oorspronkelijke concept in WhatsApp.",
    });
    return;
  }
  await revise(tx, c, actor, "WhatsApp " + d.status, {
    viewingVersion: d.updatedAt,
    state: d.status === "uncertain" ? "onzeker" : "nakijken",
    reason:
      "Controleer de WhatsApp-verzending. Er volgt geen automatische herhaling.",
  });
}
