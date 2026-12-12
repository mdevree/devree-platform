import {logChange} from "./office/audit";
import type { Task, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  acceptedAddress,
  canApply,
  classifyTask,
  mailGroup,
  type Finding,
} from "./taskRules";
import type { TaxatieMailPayload } from "./taxatieMail";
import { isIndividueleBezichtiging } from "./systemDataQuality";

export const activeStatuses = ["open", "bezig", "wacht_op_klant"];
export const reviewSetting = "task_review_enabled";
const selectMail = {
  id: true,
  subject: true,
  fromEmail: true,
  mailbox: true,
  archiveStatus: true,
  projectId: true,
  createdAt: true,
  reviewedAt: true,
  reviewedBy: true,
  nextcloudPath: true,
  updatedAt: true,
  error: true,
};
type Mail = Prisma.TaxatieMailArchiveGetPayload<{ select: typeof selectMail }>;
const mailIndex = (mailbox: string, subject: string) =>
  mailbox.toLowerCase() + "\n" + subject;
function findReviewMail(
  t: Task,
  byId: Map<string, Mail>,
  byTitle: Map<string, Mail[]>,
) {
  if (t.subjectId) return byId.get(t.subjectId);
  const mailbox = t.description?.match(/^Mailbox: (.+)$/m)?.[1];
  const sender = t.description?.match(/^Van: (.+)$/m)?.[1];
  const subject = t.title.slice("Controleer taxatiemail: ".length);
  if (!mailbox || !sender) return;
  const found = byTitle
    .get(mailIndex(mailbox, subject))
    ?.filter(
      (a) =>
        a.fromEmail === sender &&
        Math.abs(+a.createdAt - +t.createdAt) < 600000,
    );
  return found?.length === 1 ? found[0] : undefined;
}
const check = (
  key: string,
  text: string,
  at: Date,
  group: Finding["group"] = "controle",
): Finding => ({ key, text, at, group });
const done = (key: string, text: string, at: Date): Finding => ({
  key,
  text,
  at,
  group: "automatisch",
  next: "afgerond",
});
function reviewArchive(t: Task, mail?: Mail) {
  if (
    mail &&
    mail.reviewedAt &&
    mail.reviewedBy &&
    mail.archiveStatus === "archived" &&
    mail.nextcloudPath &&
    !mail.error &&
    t.sourceKey === "archive:" + mail.id
  )
    return done(
      "archive:" + mail.id,
      "Controle en archivering bevestigd.",
      mail.reviewedAt,
    );
  return check(
    mail ? "archive:" + mail.id : "task:" + t.id,
    mail
      ? "Controleer de dossierkoppeling en archivering."
      : "Geen unieke koppeling met het mailarchief. Controleer het oorspronkelijke bericht.",
    mail?.createdAt ?? t.createdAt,
    mail?.archiveStatus === "failed" ||
      t.priority === "urgent" ||
      /correctie|verbeter|afgewezen|klacht|spoed/i.test(t.title)
      ? "urgent"
      : Date.now() - +t.createdAt > 14 * 86400000
        ? "mail"
        : mailGroup(t.title),
  );
}
export async function persistFinding(t: Task, f: Finding, now: Date) {
  const next = canApply(t, f, now) ? f.next! : t.status;
  const changed = t.status !== next;
  if (f.next && !changed) return false;
  if (
    changed &&
    (await prisma.taskHistory.findFirst({
      where: { taskId: t.id, actor: "system", evidenceKey: f.key },
    }))
  )
    return false;
  return prisma.$transaction(async (tx) => {
    const row = await tx.task.updateMany({
      where: {
        id: t.id,
        status: t.status,
        updatedAt: t.updatedAt,
        manualAt: t.manualAt,
      },
      data: {
        reviewGroup: f.group,
        ...(f.key.startsWith("archive:") && !t.subjectId
          ? { taskKind: "archive", subjectId: f.key.slice(8) }
          : {}),
        ...(f.key.startsWith("nwwi:")
          ? { taskKind: "accept", subjectId: f.key.slice(5) }
          : {}),
        evidenceKey: f.key,
        explanation: f.text,
        checkedAt: now,
        ...(changed
          ? { status: next, completedAt: next === "afgerond" ? now : null }
          : {}),
      },
    });
    if (!row.count) return false;
    await logChange(tx,"taak",t.id,"system","broncontrole",t,await tx.task.findUniqueOrThrow({where:{id:t.id}}),f.key);
    if (changed)
      await tx.taskHistory.create({
        data: {
          taskId: t.id,
          actor: "system",
          previousStatus: t.status,
          nextStatus: next,
          evidenceKey: f.key,
          explanation: f.text + " Bronmoment " + f.at.toISOString(),
        },
      });
    return true;
  });
}
async function inspect(
  t: Task,
  kind: string | null,
  now: Date,
): Promise<Finding | undefined> {
  const { projectId, subjectId, contactId } = t;
  const since = t.manualAt ?? t.createdAt;
  if (kind === "accept" && projectId) {
    const p = await prisma.project.findUnique({
      where: { id: projectId },
      select: {
        type: true,
        projectStatus: true,
        cancelledAt: true,
        woningAdres: true,
        woningPostcode: true,
      },
    });
    if (
      !p ||
      p.type !== "TAXATIE" ||
      p.cancelledAt ||
      p.projectStatus === "GEANNULEERD"
    )
      return;
    const repeated = await prisma.project.count({
      where: {
        type: "TAXATIE",
        woningAdres: p.woningAdres,
        woningPostcode: p.woningPostcode,
      },
    });
    if (
      repeated !== 1 ||
      (!t.taskKind &&
        !t.description?.startsWith("NWWI taxatieaanvraag ontvangen."))
    )
      return check(
        "project:" + projectId,
        "Controleer welke opdracht bij de taak hoort.",
        t.createdAt,
      );
    const mails = await prisma.taxatieMailArchive.findMany({
      where: {
        projectId,
        subject: { startsWith: "Opdrachtbevestiging" },
        matchStatus: "matched",
        archiveStatus: "archived",
        nextcloudPath: { not: null },
        error: null,
        matchScore: { gte: 85 },
        receivedAt: { gte: since, lte: now },
      },
      orderBy: { receivedAt: "desc" },
      select: { id: true, rawPayload: true, receivedAt: true },
    });
    for (const m of mails) {
      if (
        m.receivedAt &&
        +m.receivedAt - +t.createdAt <= 30 * 86400000 &&
        m.rawPayload &&
        acceptedAddress(
          m.rawPayload as TaxatieMailPayload,
          p.woningAdres,
          p.woningPostcode,
        )
      ) {
        return done(
          "nwwi:" + m.id,
          "NWWI bevestigt acceptatie van de opdracht voor dit adres en deze postcode.",
          m.receivedAt,
        );
      }
    }
    if (
      mails.length ||
      ["AFGEROND", "RAPPORT_CONCEPT"].includes(p.projectStatus || "")
    )
      return check(
        "project:" + projectId,
        "Controleer de acceptatie in NWWI. Het dossier is verder gevorderd, maar sluitend bewijs ontbreekt.",
        now,
      );
  }
  if ((kind === "schedule" || kind === "confirm") && projectId && contactId) {
    const options = await prisma.agendaAfspraak.findMany({
      where: {
        projectId,
        mauticContactId: contactId,
        agstatus: "Definitief",
        aginactive: false,
        agbegin: { gte: t.createdAt },
        ...(subjectId ? { id: subjectId } : {}),
      },
      select: { id: true, agtype: true, agbegin: true, createdAt: true },
    });
    const visits = options.filter((a) => isIndividueleBezichtiging(a.agtype));
    if (visits.length !== 1) return;
    const a = visits[0];
    if (
      kind === "schedule" &&
      t.taskKind &&
      a.id === subjectId &&
      a.createdAt >= since
    )
      return done(
        "agenda:" + a.id,
        "Individuele afspraak definitief voor de gekoppelde relatie en woning.",
        a.createdAt,
      );
    const sent = await prisma.appointmentConfirmation.findFirst({
      where: {
        agendaAfspraakId: a.id,
        projectId,
        mauticContactId: contactId,
        appointmentStart: a.agbegin,
        status: { in: ["sent", "confirmed"] },
        sentAt: { gte: since },
        cancelledAt: null,
        deliveryError: null,
      },
    });
    if (
      kind === "confirm" &&
      t.taskKind &&
      a.id === subjectId &&
      sent?.confirmedAt &&
      sent.status === "confirmed"
    )
      return done(
        "confirmation:" + sent.id,
        "De klant heeft deze afspraak bevestigd.",
        sent.confirmedAt,
      );
    return check(
      "agenda:" + a.id,
      sent
        ? "Bevestiging verzonden. Controleer of aan de opdracht is voldaan."
        : "Definitieve bezichtiging gevonden. Controleer de taak.",
      a.createdAt,
    );
  }
  if (kind === "signature" && projectId) {
    const proposals = await prisma.projectProposal.findMany({
      where: {
        projectId,
        status: "ACCEPTED",
        documensoDocumentId: { not: null },
      },
      select: { id: true, documensoDocumentId: true },
    });
    for (const proposal of proposals) {
      const key = "signed:" + proposal.id;
      const info = (await prisma.appSetting.findUnique({ where: { key } }))
        ?.value as { at: string; documentId: number; projectId: string } | null;
      if (
        !info ||
        info.projectId !== projectId ||
        info.documentId !== proposal.documensoDocumentId ||
        new Date(info.at) < since
      )
        continue;
      if (t.taskKind && subjectId === String(info.documentId))
        return done(
          key,
          "Documenso bevestigt volledige ondertekening van het gekoppelde document.",
          new Date(info.at),
        );
      return check(
        key,
        "Ondertekend document gevonden. Controleer of dit de bedoelde opdracht is.",
        new Date(info.at),
      );
    }
  }
  if (kind === "payment" && projectId && subjectId && t.taskKind) {
    const i = await prisma.projectDebiteurenInvoice.findFirst({
      where: {
        id: subjectId,
        projectId,
        paidAt: { gte: since },
        amountInclCents: { gt: 0 },
        status: "paid",
        syncError: null,
        lastSyncedAt: { gte: new Date(+now - 86400000) },
      },
    });
    if (i?.paidAt && i.lastSyncedAt && i.lastSyncedAt >= i.paidAt)
      return done(
        "invoice:" + i.id,
        "Gekoppelde factuur volledig betaald volgens Debiteuren.",
        i.paidAt,
      );
  }
  if (kind === "callback" || t.category === "telefonie") {
    const requests = await prisma.pbxRequest.findMany({
      where: { taskId: t.id },
      select: { contactId: true, receivedAt: true },
    });
    const person =
      contactId ?? (requests.length === 1 ? requests[0].contactId : null);
    if (person) {
      const call = await prisma.call.findFirst({
        where: {
          mauticContactId: person,
          timestamp: { gt: since },
          direction: "outbound",
          notes: { some: {} },
        },
        orderBy: { timestamp: "desc" },
      });
      if (call)
        return check(
          "call:" + call.id,
          "Uitgaand gesprek met notitie gevonden. Is de vraag afgehandeld?",
          call.timestamp,
        );
    }
  }
  if (
    contactId &&
    (kind === "reply" || kind === "callback" || kind === "proposal")
  ) {
    const sent = await prisma.followUpDraft.findFirst({
      where: {
        mauticContactId: contactId,
        ...(projectId ? { projectId } : {}),
        status: "sent",
        sentAt: { gt: since },
        deliveryError: null,
      },
      orderBy: { sentAt: "desc" },
    });
    if (sent?.sentAt)
      return check(
        "draft:" + sent.id,
        "Later bericht verzonden. Controleer de inhoud en de ontvanger.",
        sent.sentAt,
      );
    const message = await prisma.waMessage.findFirst({
      where: {
        conversation: { mauticContactId: contactId },
        direction: "OUTBOUND",
        deliveryStatus: { in: ["DELIVERED", "READ"] },
        createdAt: { gt: since },
      },
      orderBy: { createdAt: "desc" },
    });
    if (message)
      return check(
        "wa:" + message.id,
        "WhatsApp-bericht afgeleverd. Controleer of dit de vraag beantwoordt.",
        message.createdAt,
      );
  }
}
export async function runReview(write = false, onlyId?: string) {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: {
      status: { in: activeStatuses },
      ...(onlyId ? { id: onlyId } : {}),
    },
    orderBy: { id: "asc" },
  });
  const mails = tasks.some(
    (t) =>
      t.taskKind === "archive" || t.title.startsWith("Controleer taxatiemail:"),
  )
    ? await prisma.taxatieMailArchive.findMany({ select: selectMail })
    : [];
  const byId = new Map(mails.map((a) => [a.id, a]));
  const byTitle = new Map<string, Mail[]>();
  for (const a of mails) {
    const key = mailIndex(a.mailbox, a.subject || "");
    const bin = byTitle.get(key) ?? [];
    bin.push(a);
    byTitle.set(key, bin);
  }
  const counts = {
    checked: tasks.length,
    automatic: 0,
    review: 0,
    mail: 0,
    urgent: 0,
    linked: 0,
    unchanged: 0,
    applied: 0,
    conflicts: 0,
  };
  const untouched: string[] = [];
  for (const t of tasks) {
    const kind = t.taskKind ?? classifyTask(t.title);
    const m = kind === "archive" ? findReviewMail(t, byId, byTitle) : undefined;
    if (m) counts.linked++;
    let f =
      kind === "archive" ? reviewArchive(t, m) : await inspect(t, kind, now);
    if (f?.next && !canApply(t, f, now)) f = undefined;
    if (!f || (t.manualAt && f.at <= t.manualAt && kind !== "archive")) {
      counts.unchanged++;
      untouched.push(t.id);
      continue;
    }
    if (f.next) counts.automatic++;
    else if (f.group === "controle") counts.review++;
    else counts[f.group === "urgent" ? "urgent" : "mail"]++;
    if (!write) continue;
    if (
      !f.next &&
      t.reviewGroup === f.group &&
      t.explanation === f.text &&
      t.evidenceKey === f.key
    ) {
      untouched.push(t.id);
      continue;
    }
    if (await persistFinding(t, f, now)) {
      if (f.next) counts.applied++;
    } else counts.conflicts++;
  }
  if (write) {
    // Avoid changing the task's business timestamp when only the scan time changes.
    for (let i = 0; i < untouched.length; i += 200) {
      const { Prisma } = await import("@prisma/client");
      await prisma.$executeRaw`UPDATE tasks SET checkedAt=${now} WHERE id IN (${Prisma.join(untouched.slice(i, i + 200))})`;
    }
    if (!onlyId)
      await prisma.appSetting.upsert({
        where: { key: "last_task_review" },
        create: {
          key: "last_task_review",
          value: { ...counts, at: now.toISOString() },
        },
        update: { value: { ...counts, at: now.toISOString() } },
      });
  }
  return counts;
}
let busy = false;
export async function checkIfEnabled(id?: string) {
  if (busy) return;
  busy = true;
  try {
    if (
      (await prisma.appSetting.findUnique({ where: { key: reviewSetting } }))
        ?.value === true
    )
      await runReview(true, id);
  } catch {
    console.error("Taakcontrole mislukt. Volgende ronde probeert opnieuw.");
  } finally {
    busy = false;
  }
}
export function startReview() {
  setTimeout(() => void checkIfEnabled(), 30000).unref();
  setInterval(() => void checkIfEnabled(), 900000).unref();
}
