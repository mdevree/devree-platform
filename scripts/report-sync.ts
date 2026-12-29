import { readFileSync } from "node:fs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import {
  complete,
  addressOf,
  chunks,
  hash,
  registered,
  compact,
  localDay,
  origin,
  sender,
  prefix,
  type Report,
} from "../src/lib/knowledge/registration";

const apply = process.argv[2] === "--apply";
async function reconcile(tx: Prisma.TransactionClient, rows: Report[]) {
  const stats: Record<string, number> = {
    apply: Number(apply),
    total: rows.length,
  };
  const inc = (k: string) => {
    stats[k] = (stats[k] || 0) + 1;
  };
  const projects = await tx.project.findMany({
    where: { type: "TAXATIE" },
    select: {
      id: true,
      projectStatus: true,
      cancelledAt: true,
      createdAt: true,
      realworksId: true,
      woningAdres: true,
      woningPlaats: true,
      woningPostcode: true,
    },
  });
  const sources = await tx.knowledgeSource.findMany({
    where: {
      OR: [
        { realworksTaxcode: { not: null } },
        { notionPageId: { not: null } },
        { realworksDossierNumber: { not: null } },
        { slug: { startsWith: "notion-taxatie-" } },
        { sourceType: { in: ["VALIDATED_REPORT", "DRAFT_REPORT"] } },
      ],
    },
  });
  const mail = await tx.taxatieMailArchive.findMany({
    where: {
      fromEmail: sender,
      subject: { startsWith: prefix },
      receivedAt: { gte: new Date("2026-08-31") },
    },
    select: {
      id: true,
      matchStatus: true,
      matchScore: true,
      archiveStatus: true,
      subject: true,
      fromEmail: true,
      receivedAt: true,
      rawPayload: true,
      projectId: true,
    },
  });
  const visits = await tx.agendaAfspraak.findMany({
    where: { agtype: "Taxatie" },
    select: {
      agbegin: true,
      agobjcode: true,
      projectId: true,
      aglocation: true,
      aginactive: true,
      agstatus: true,
    },
  });
  for (const r of rows) {
    const why = await check(r);
    inc(why);
    if (process.argv[2] === "--inspect")
      console.log(/^T\d{6}$/.test(r.code) ? r.code : "-", why);
  }
  return stats;
  async function check(r: Report) {
    if (!complete(r)) return "incomplete";
    const loc = addressOf(r);
    if (!loc) return "address";
    if (
      rows.some(
        (b) =>
          b.page !== r.page &&
          (b.validation === r.validation ||
            b.code === r.code ||
            compact(b.dossier) === compact(r.dossier)),
      )
    )
      return "duplicate";
    const slug = "notion-taxatie-" + r.code.toLowerCase();
    const hits = sources.filter(
      (s) =>
        s.realworksTaxcode?.toUpperCase() === r.code ||
        s.notionPageId?.replaceAll("-", "").toLowerCase() === r.page ||
        s.slug === slug ||
        s.realworksDossierNumber?.toLowerCase() === r.dossier.toLowerCase() ||
        String(
          (s.metadata as { validationId?: string } | null)?.validationId,
        ) === r.validation,
    );
    const prev = hits[0];
    const old = prev?.metadata as Record<string, Prisma.InputJsonValue> | null;
    if (
      hits.length > 1 ||
      (prev &&
        (prev.realworksTaxcode !== r.code ||
          prev.notionPageId?.replaceAll("-", "") !== r.page ||
          prev.realworksDossierNumber !== r.dossier ||
          old?.validationId !== r.validation ||
          compact(prev.reportAddress || "") !== compact(r.address)))
    )
      return "sourceConflict";
    const messages = mail.filter((m) =>
      m.subject?.startsWith(prefix + r.validation + " - "),
    );
    if (messages.length !== 1 || !registered(r, messages[0]))
      return "registration";
    const m = messages[0];
    const candidates = projects.filter(
      (p) => compact(p.woningAdres || "") === compact(r.address),
    );
    const p = candidates[0];
    if (
      candidates.length !== 1 ||
      p.id !== m.projectId ||
      p.cancelledAt ||
      p.projectStatus === "GEANNULEERD" ||
      compact(p.woningPostcode || "") !== compact(loc.zip) ||
      compact(p.woningPlaats || "") !== compact(loc.city) ||
      localDay(p.createdAt) > r.inspection ||
      (p.realworksId && p.realworksId !== r.code) ||
      projects.some((x) => x.realworksId === r.code && x.id !== p.id) ||
      sources.some((x) => x.projectId === p.id && x.id !== prev?.id)
    )
      return "project";
    if (
      rows.some(
        (b) => b.page !== r.page && compact(b.address) === compact(r.address),
      )
    )
      return "repeatAddress";
    const appointments = visits.filter(
      (v) => v.agobjcode === r.code || v.projectId === p.id,
    );
    const a = appointments[0];
    if (
      appointments.length !== 1 ||
      a.agobjcode !== r.code ||
      a.aginactive !== false ||
      a.agstatus !== "Definitief" ||
      !a.agbegin ||
      localDay(a.agbegin) !== r.inspection ||
      (a.projectId && a.projectId !== p.id)
    )
      return "visit";
    if (
      visits.some(
        (b) =>
          b !== a &&
          b.aglocation &&
          b.agbegin &&
          Math.abs(b.agbegin.getTime() - a.agbegin!.getTime()) <
            60 * 86400000 &&
          [
            compact(r.address),
            compact(
              loc.zip + " " + loc.city + " " + r.address.split(",")[0].trim(),
            ),
          ].includes(compact(b.aglocation)),
      )
    )
      return "repeatVisit";
    if (
      a.aglocation &&
      ![
        compact(r.address),
        compact(
          loc.zip + " " + loc.city + " " + r.address.split(",")[0].trim(),
        ),
      ].includes(compact(a.aglocation))
    )
      return "location";
    const fields = chunks(r);
    const checksum = hash(
      fields.map((f) => f.fieldKey + ":" + f.content).join("\n"),
    );
    if (prev?.status === "ACTIVE") {
      if (old?.origin !== origin) return "existing";
      if (
        prev.projectId !== p.id ||
        old.inspectionDate !== r.inspection ||
        old.archiveId !== m.id
      )
        return "sourceConflict";
      if (prev.checksum === checksum) return "existing";
      if (apply)
        await tx.knowledgeValidationEvent.upsert({
          where: { archiveId: "notion-change:" + prev.id + ":" + checksum },
          create: {
            archiveId: "notion-change:" + prev.id + ":" + checksum,
            sourceId: prev.id,
            eventType: "NOTION_CHANGED",
            matchStatus: "REVIEW",
            matchedBy: origin,
            details: { checksum, modified: r.modified, fields: r.fields },
          },
          update: {},
        });
      return "changed";
    }
    if (
      prev &&
      (prev.status !== "PENDING" ||
        prev.sourceType !== "DRAFT_REPORT" ||
        prev.validationStatus !== "PENDING_NOTION_DRAFT" ||
        prev.projectId !== null)
    )
      return "pendingReview";
    const event = await tx.knowledgeValidationEvent.findUnique({
      where: { archiveId: m.id },
    });
    if (
      event &&
      (event.sourceId ||
        event.matchStatus !== "UNMATCHED" ||
        event.eventType !== "NWWI_EVENT")
    )
      return "priorEvent";
    const prior = prev
      ? await tx.knowledgeChunk.findMany({
          where: { sourceId: prev.id },
          select: { fieldKey: true, content: true, position: true },
        })
      : [];
    if (
      prior.some(
        (f) =>
          !fields.some(
            (c) => c.fieldKey === f.fieldKey && c.content === f.content,
          ),
      ) ||
      new Set(prior.map((c) => c.fieldKey)).size !== prior.length
    )
      return "draftDiffers";
    const add = fields.filter(
      (c) => !prior.some((x) => x.fieldKey === c.fieldKey),
    );
    if (apply) {
      const metadata = {
        ...old,
        origin,
        archiveId: m.id,
        validationId: r.validation,
        inspectionDate: r.inspection,
        notionModified: r.modified,
        completeReportFieldCount: fields.length,
        textOrigin: "Notion",
        ...(prev
          ? { previousMetadata: old, previousChecksum: prev.checksum }
          : {}),
      };
      const data = {
        status: "ACTIVE",
        sourceType: "REGISTERED_REPORT",
        authorityRank: 35,
        validationStatus: "NWWI_REGISTERED",
        projectId: p.id,
        metadata,
        checksum,
        publisher: "De Vree · Notion-tekst bij NWWI-registratie",
      };
      const s = prev
        ? await tx.knowledgeSource.update({
            where: {
              id: prev.id,
              updatedAt: prev.updatedAt,
              status: "PENDING",
            },
            data,
          })
        : await tx.knowledgeSource.create({
            data: {
              ...data,
              slug,
              title: r.address,
              notionPageId: r.page,
              realworksTaxcode: r.code,
              realworksDossierNumber: r.dossier,
              reportAddress: r.address,
              reportPostcode: loc.zip,
              reportCity: loc.city,
              reportPropertyType: r.kind,
              reportBuildYear: r.year,
            },
          });
      const start = 1 + Math.max(-1, ...prior.map((f) => f.position));
      await tx.knowledgeChunk.createMany({
        data: add.map((f, i) => ({
          ...f,
          position: start + i,
          sourceId: s.id,
        })),
      });
      if (
        (await tx.knowledgeChunk.count({ where: { sourceId: s.id } })) !==
        fields.length
      )
        throw Error("readback");
      const proof = {
        archiveId: m.id,
        sourceId: s.id,
        eventType: "NWWI_REGISTERED",
        matchStatus: "MATCHED",
        matchedBy: origin,
        occurredAt: m.receivedAt,
        details: {
          checksum,
          project: p.id,
          added: add.length,
          upgraded: Boolean(prev),
          ...(event ? { signal: event.details } : {}),
        },
      };
      if (event)
        await tx.knowledgeValidationEvent.update({
          where: { id: event.id, sourceId: null, matchStatus: "UNMATCHED" },
          data: proof,
        });
      else await tx.knowledgeValidationEvent.create({ data: proof });
    }
    stats.fields = (stats.fields || 0) + add.length;
    return prev ? "upgraded" : "new";
  }
}
async function run() {
  const rows: Report[] = JSON.parse(readFileSync(0, "utf8"));
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    new Set(rows.map((r) => r.page)).size !== rows.length
  )
    throw Error("input");
  const result = await prisma.$transaction((tx) => reconcile(tx, rows), {
    isolationLevel: apply ? "Serializable" : "RepeatableRead",
    timeout: 25000,
  });
  console.log(JSON.stringify(result));
}
run()
  .catch(() => {
    console.error("Rapportcontrole afgebroken");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
