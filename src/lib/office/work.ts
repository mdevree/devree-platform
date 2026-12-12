import type {
  AgendaAfspraak,
  OfficeReview,
  Task,
  Prisma,
} from "@prisma/client";
import { type Db, logChange } from "./audit";
import { type Step, type Topic, topics, draftFor } from "./notes";
import { localInstant } from "./time";
import { isIndividueleBezichtiging } from "../systemDataQuality";

export class Stale extends Error {}
export async function insertReview(
  tx: Db,
  data: Prisma.OfficeReviewUncheckedCreateInput,
  actor: string,
) {
  const row = await tx.officeReview.create({ data });
  await logChange(
    tx,
    "opvolging",
    row.id,
    actor,
    "aangemaakt",
    null,
    row,
    row.sourceKey,
  );
  return row;
}
export async function revise(
  tx: Db,
  row: OfficeReview,
  actor: string,
  action: string,
  patch: Partial<
    Pick<OfficeReview, "state" | "body" | "title" | "ownerId" | "evidence">
  >,
  evidence?: string,
) {
  const changed = await tx.officeReview.updateMany({
    where: { id: row.id, version: row.version },
    data: { ...patch, version: { increment: 1 } },
  });
  if (changed.count !== 1) throw new Stale();
  const next = await tx.officeReview.findUniqueOrThrow({
    where: { id: row.id },
  });
  await logChange(
    tx,
    "opvolging",
    row.id,
    actor,
    action,
    row,
    next,
    evidence || row.sourceKey,
  );
  return next;
}
export function eligible(a: AgendaAfspraak) {
  return (
    isIndividueleBezichtiging(a.agtype) &&
    !/aankoop/i.test(a.agtype || "") &&
    !a.aginactive &&
    a.agstatus === "Definitief" &&
    !!a.mauticContactId &&
    !!a.agbegin &&
    a.agbegin <= new Date()
  );
}

export async function registerSteps(
  tx: Db,
  a: AgendaAfspraak,
  steps: Step[],
  actor: string,
  source = "verslag",
) {
  if (!eligible(a)) throw new Stale();
  const paused = steps.some((x) => x.kind === "pause");
  for (const [index, s] of steps.entries()) {
    const key = "afspraak:" + a.id + ":" + index;
    const wait = s.kind === "wait",
      pause = s.kind === "pause",
      check = s.kind === "check" || (paused && !pause);
    const title = s.title.trim();
    const task = pause
      ? null
      : await tx.task.create({
          data: {
            sourceKey: key,
            taskKind: wait ? "office_wait" : "office_promise",
            contactId: a.mauticContactId,
            subjectId: a.id,
            projectId: a.projectId,
            assigneeId: actor,
            creatorId: actor,
            title,
            category: "verkoop",
            dueDate: s.due ? localInstant(s.due) : null,
            status: wait ? "wacht_op_klant" : "open",
            reviewGroup: check ? "controle" : null,
            explanation: check
              ? "Controleer de afspraak en eventuele contactbeperking."
              : "Bevestigd in het bezichtigingsverslag.",
          },
        });
    if (task)
      await logChange(
        tx,
        "taak",
        task.id,
        actor,
        "aangemaakt",
        null,
        task,
        key,
      );
    await insertReview(
      tx,
      {
        sourceKey: key,
        kind: s.kind,
        appointmentId: a.id,
        projectId: a.projectId,
        contactId: a.mauticContactId,
        taskId: task?.id,
        ownerId: actor,
        state: pause ? "rust" : check ? "controle" : wait ? "wachten" : "open",
        body: check ? "" : draftFor(s),
        title,
        evidence: source,
      },
      actor,
    );
  }
}
export async function syncManualTask(
  tx: Db,
  old: Task,
  next: Task,
  actor: string,
) {
  await logChange(
    tx,
    "taak",
    next.id,
    actor,
    "gewijzigd",
    old,
    next,
    old.sourceKey,
  );
  if (!old.taskKind?.startsWith("office_")) return;
  const review = await tx.officeReview.findUnique({
    where: { taskId: next.id },
  });
  if (!review) return;
  if (old.projectId !== next.projectId || next.title.length > 180)
    throw new Stale();
  const state =
    next.status === "afgerond"
      ? "afgerond"
      : next.status === "gearchiveerd"
        ? "afgewezen"
        : next.status === "wacht_op_klant"
          ? "wachten"
          : "open";
  await revise(tx, review, actor, "taak bijgewerkt", {
    state,
    title: next.title,
    ownerId: next.assigneeId,
    ...(next.title !== old.title
      ? { body: "", state: state === "open" ? "controle" : state }
      : {}),
  });
}
export async function setTaskState(
  tx: Db,
  row: OfficeReview,
  status: string,
  actor: string,
  reason: string,
) {
  if (!row.taskId) return;
  const task = await tx.task.findUniqueOrThrow({ where: { id: row.taskId } });
  if (
    task.projectId !== row.projectId ||
    task.contactId !== row.contactId ||
    task.subjectId !== row.appointmentId ||
    task.timerStartedAt ||
    task.sourceKey !== row.sourceKey
  )
    throw new Stale();
  if (task.status === status) return;
  const now = new Date();
  const changed = await tx.task.updateMany({
    where: { id: task.id, updatedAt: task.updatedAt },
    data: {
      status,
      completedAt: status === "afgerond" ? now : null,
      manualAt: actor === "system" ? task.manualAt : now,
      explanation: reason,
      reviewGroup: null,
    },
  });
  if (changed.count !== 1) throw new Stale();
  const next = await tx.task.findUniqueOrThrow({ where: { id: task.id } });
  await logChange(
    tx,
    "taak",
    task.id,
    actor,
    reason,
    task,
    next,
    row.sourceKey,
  );
  await tx.taskHistory.create({
    data: {
      taskId: task.id,
      previousStatus: task.status,
      nextStatus: status,
      actor,
      evidenceKey: row.sourceKey,
      explanation: reason,
    },
  });
}
export async function sellerInput(
  tx: Db,
  a: AgendaAfspraak,
  feedback: Topic[],
  actor: string,
) {
  if (!a.projectId || !eligible(a) || !feedback.length) return;
  const project = await tx.project.findUnique({ where: { id: a.projectId } });
  if (
    !project ||
    project.cancelledAt ||
    project.type !== "VERKOOP" ||
    !["ACTIEF", "LIVE_FUNDA", "ONDER_BOD"].includes(project.projectStatus || "")
  )
    return;
  await tx.$queryRaw`SELECT id FROM projects WHERE id=${project.id} FOR UPDATE`;
  const sourceKey = "verkoper:" + project.id;
  const last = await tx.officeReview.findFirst({
    where: { projectId: project.id, kind: "seller" },
    orderBy: { createdAt: "desc" },
  });
  const stop = !!last && ["afgerond", "afgewezen"].includes(last.state);
  const since = stop ? last.updatedAt : null;
  // Store only confirmed categories for the seller, never the original or the buyer's identity in the text.
  const existing = await tx.officeReview.findMany({
    where: {
      projectId: project.id,
      kind: "feedback",
      state: "bevestigd",
      ...(since ? { createdAt: { gt: since } } : {}),
    },
    orderBy: { createdAt: "asc" },
  });
  const pending = last && !stop ? last : null;
  const batch = pending?.sourceKey || sourceKey + ":" + a.id;
  await insertReview(
    tx,
    {
      sourceKey: "feedback:" + a.id,
      appointmentId: a.id,
      projectId: project.id,
      contactId: a.mauticContactId,
      ownerId: actor,
      kind: "feedback",
      state: "bevestigd",
      title: "Bevestigde kijkreactie",
      body: feedback.join(","),
      evidence: batch,
    },
    actor,
  );
  const byContact = new Map<number, Topic[]>();
  for (const e of existing)
    if (e.evidence === batch && e.contactId)
      byContact.set(
        e.contactId,
        e.body.split(",").filter((k) => Object.hasOwn(topics, k)) as Topic[],
      );
  byContact.set(a.mauticContactId!, feedback);
  const generated = sellerText([...byContact.values()]);
  const title =
    "Terugkoppeling verkoper · " +
    (project.woningAdres || project.name).slice(0, 130);
  if (!pending) {
    await insertReview(
      tx,
      {
        sourceKey: batch,
        kind: "seller",
        state: "open",
        title,
        body: generated,
        ownerId: actor,
        evidence: a.id,
        projectId: project.id,
      },
      actor,
    );
  } else {
    const edited = await tx.officeChange.findFirst({
      where: {
        domain: "opvolging",
        recordId: pending.id,
        action: { in: ["bewerkt", "goedgekeurd", "opnieuw bekeken"] },
      },
    });
    await revise(
      tx,
      pending,
      "system",
      "nieuwe reacties",
      {
        body: edited ? pending.body : generated,
        state: edited ? "controle" : "open",
        evidence: a.id,
      },
      a.id,
    );
  }
}
export function sellerText(groups: Topic[][]) {
  const lines = Object.entries(topics).flatMap(([k, label]) => {
    const n = groups.filter((g) => g.includes(k as Topic)).length;
    return n
      ? [label + " (" + n + " " + (n === 1 ? "kijker" : "kijkers") + ")."]
      : [];
  });
  return [
    "Goedendag,",
    "",
    "Hierbij een terugkoppeling over uw woning op basis van " +
      groups.length +
      (groups.length === 1 ? " kijkreactie." : " kijkreacties."),
    "",
    ...lines,
    "",
    "Met vriendelijke groet,",
    "De Vree Makelaardij",
  ].join("\n");
}
