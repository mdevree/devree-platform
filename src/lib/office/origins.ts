import { prisma } from "../prisma";
import {
  earlierViewing,
  emptyOrigin,
  netInvoices,
  type Origin,
} from "./source";
import { insertReview, revise, Stale } from "./work";
import { logChange } from "./audit";

export async function saveOrigin(
  projectId: string,
  input: Origin,
  actor: string,
  version: number,
) {
  const sourceKey = "herkomst:" + projectId;
  return prisma.$transaction(async (tx) => {
    const p = await tx.project.findUniqueOrThrow({
      where: { id: projectId, type: "VERKOOP" },
    });
    const old = await tx.officeReview.findUnique({ where: { sourceKey } });
    if ((old?.version ?? 0) !== version) throw new Stale();
    const next = {
      title: input.channel,
      evidence: input.evidence.trim(),
      body: input.reason.trim(),
    };
    if (next.evidence.length > 190) throw new Stale();
    const updated = old
      ? await revise(tx, old, actor, "bron aangepast", next)
      : await insertReview(
          tx,
          {
            ...next,
            sourceKey,
            kind: "origin",
            state: "bevestigd",
            ownerId: actor,
            projectId: p.id,
          },
          actor,
        );
    await logChange(
      tx,
      "herkomst",
      projectId,
      actor,
      "bron bevestigd",
      old
        ? {
            channel: old.title,
            reason: old.body,
            evidence: old.evidence,
            version: old.version,
          }
        : null,
      { ...input, version: updated.version },
      sourceKey,
    );
    return updated.version;
  });
}
export async function origins(from: Date, to: Date, id?: string) {
  const projects = await prisma.project.findMany({
    where: {
      type: "VERKOOP",
      ...(id ? { id } : { createdAt: { gte: from, lt: to } }),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      createdAt: true,
      projectStatus: true,
      cancelledAt: true,
      contacts: {
        where: { role: "opdrachtgever" },
        select: { mauticContactId: true },
      },
      proposals: {
        where: { status: "ACCEPTED", documensoDocumentId: { not: null } },
        select: { id: true, documensoDocumentId: true },
      },
      debiteurenInvoices: {
        select: {
          debiteurenFactuurId: true,
          status: true,
          amountExclCents: true,
          paidAt: true,
          syncError: true,
        },
      },
      calls: {
        where: { direction: "inbound", reason: "completed", status: "ended" },
        orderBy: { timestamp: "asc" },
        select: { timestamp: true, mauticContactId: true },
      },
      agendaAfspraken: {
        where: {
          agstatus: "Definitief",
          aginactive: false,
          agtype: { contains: "Verkoopgesprek" },
          agbegin: { lt: new Date() },
        },
        select: { id: true, mauticContactId: true, agbegin: true },
      },
    },
  });
  const contacts = [
    ...new Set(
      projects.flatMap((p) => p.contacts.map((c) => c.mauticContactId)),
    ),
  ];
  const [views, sources, signs] = await Promise.all([
    prisma.agendaAfspraak.findMany({
      where: {
        mauticContactId: { in: contacts },
        agtype: { contains: "bezichtig" },
        agstatus: "Definitief",
        aginactive: false,
      },
      select: {
        id: true,
        mauticContactId: true,
        projectId: true,
        agtype: true,
        agstatus: true,
        aginactive: true,
        agbegin: true,
      },
      orderBy: { agbegin: "asc" },
    }),
    prisma.officeReview.findMany({
      where: { projectId: { in: projects.map((x) => x.id) }, kind: "origin" },
    }),
    prisma.appSetting.findMany({
      where: {
        key: {
          in: projects.flatMap((p) => p.proposals.map((r) => "signed:" + r.id)),
        },
      },
    }),
  ]);
  const assignment = new Map<number, Set<string>>();
  const allLinks = await prisma.projectDebiteurenInvoice.findMany({
    where: {
      debiteurenFactuurId: {
        in: projects.flatMap((p) =>
          p.debiteurenInvoices.map((d) => d.debiteurenFactuurId),
        ),
      },
    },
    select: { debiteurenFactuurId: true, projectId: true },
  });
  for (const d of allLinks) {
    const linked = assignment.get(d.debiteurenFactuurId) || new Set<string>();
    linked.add(d.projectId);
    assignment.set(d.debiteurenFactuurId, linked);
  }
  return projects.map((p) => {
    const owners = p.contacts.map((c) => c.mauticContactId);
    const a = views.find((v) => earlierViewing({ ...p, owners }, v)),
      source = sources.find((r) => r.projectId === p.id);
    const signed = p.proposals.some((r) => {
      const s = signs.find((s) => s.key === "signed:" + r.id)?.value as
        { documentId?: number; projectId?: string; at?: string } | undefined;
      return (
        !!s?.at &&
        Number.isFinite(Date.parse(s.at)) &&
        s.projectId === p.id &&
        s.documentId === r.documensoDocumentId
      );
    });
    const call = p.calls.find(
      (c) => c.mauticContactId && owners.includes(c.mauticContactId),
    );
    const conversation = p.agendaAfspraken.some(
      (a) => a.mauticContactId && owners.includes(a.mauticContactId),
    );
    const invoices = netInvoices(
      p.debiteurenInvoices.map((d) =>
        assignment.get(d.debiteurenFactuurId)?.size !== 1
          ? { ...d, syncError: "dubbel" }
          : d,
      ),
    );
    return {
      id: p.id,
      name: p.name,
      created: p.createdAt.toISOString(),
      ownerCount: owners.length,
      prior: a?.agbegin ? { date: a.agbegin.toISOString(), id: a.id } : null,
      version: source?.version || 0,
      origin: source
        ? {
            channel: source.title,
            reason: source.body,
            evidence: source.evidence,
          }
        : emptyOrigin,
      stage: p.projectStatus,
      cancelled: !!p.cancelledAt || p.projectStatus === "GEANNULEERD",
      signed,
      conversation,
      invoices,
      call: call?.timestamp.toISOString() || null,
    };
  });
}
