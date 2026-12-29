import { proposalQuestion } from "./questions";
import { generalPause } from "./hold";
import type { OfficeReview } from "@prisma/client";
import { type Db } from "./audit";
import { eligible, revise, setTaskState, Stale, sellerText } from "./work";
import { topics, type Topic } from "./notes";
export const commands = [
  "bewaren",
  "goedkeuren",
  "wachten",
  "hervatten",
  "afronden",
  "afwijzen",
] as const;
export type Command = (typeof commands)[number];
export function decide(
  row: Pick<OfficeReview, "state" | "body" | "kind">,
  cmd: Command,
  body: string,
) {
  if (
    row.state === "rust" &&
    row.kind === "pause" &&
    cmd === "afronden" &&
    body === row.body
  )
    return "afgerond";
  if (
    row.kind === "zoekadvies" ||
    row.kind === "feedback" ||
    row.kind === "origin" ||
    row.state === "rust" ||
    !commands.includes(cmd) ||
    typeof body !== "string" ||
    body.length > 8000
  )
    throw new Stale();
  const finished = ["afgerond", "afgewezen"].includes(row.state);
  if (finished) throw new Stale();
  if (cmd !== "bewaren" && cmd !== "goedkeuren" && body !== row.body)
    throw new Stale();
  if (cmd === "goedkeuren") {
    if (!body.trim() || row.state === "wachten") throw new Stale();
    return "goedgekeurd";
  }
  if (cmd === "bewaren") return row.state === "wachten" ? "wachten" : "open";
  if (cmd === "wachten" && row.kind !== "seller") return "wachten";
  if (cmd === "hervatten" && row.state === "wachten") return "open";
  if (cmd === "afwijzen") return "afgewezen";
  if (
    cmd === "afronden" &&
    (row.kind !== "seller" || row.state === "goedgekeurd")
  )
    return "afgerond";
  throw new Stale();
}
export async function activeSource(tx: Db, row: OfficeReview) {
  if (row.kind === "question" && !(await proposalQuestion(tx, row)))
    return false;
  if (row.appointmentId) {
    const restrictions = await tx.officeReview.findMany({
      where: { state: "rust", contactId: row.contactId },
      select: { title: true },
    });
    if (restrictions.some((x) => generalPause(x.title))) return false;
    const a = await tx.agendaAfspraak.findUnique({
      where: { id: row.appointmentId },
    });
    if (
      !a ||
      !eligible(a) ||
      a.mauticContactId !== row.contactId ||
      a.projectId !== row.projectId
    )
      return false;
    const s = await tx.appSetting.findUnique({
      where: { key: "bezichtigingsverslag:" + a.id },
    });
    if ((s?.value as { status?: string } | undefined)?.status === "verwerken")
      return false;
    if (
      await tx.officeReview.findFirst({
        where: { appointmentId: a.id, state: "rust" },
      })
    )
      return false;
  }
  if (row.projectId) {
    const p = await tx.project.findUnique({ where: { id: row.projectId } });
    if (
      !p ||
      p.cancelledAt ||
      p.projectStatus === "GEANNULEERD" ||
      (row.kind === "seller" &&
        (p.type !== "VERKOOP" ||
          !["ACTIEF", "LIVE_FUNDA", "ONDER_BOD"].includes(
            p.projectStatus || "",
          )))
    )
      return false;
  }
  return true;
}
export async function feedbackText(tx: Db, row: OfficeReview) {
  const feedback = await tx.officeReview.findMany({
    where: {
      kind: "feedback",
      evidence: row.sourceKey,
      projectId: row.projectId,
    },
    orderBy: { createdAt: "asc" },
  });
  const appointments = await tx.agendaAfspraak.findMany({
    where: {
      id: {
        in: feedback.flatMap((f) => (f.appointmentId ? [f.appointmentId] : [])),
      },
    },
  });
  const groups = new Map<number, Topic[]>();
  for (const f of feedback) {
    const a = appointments.find((x) => x.id === f.appointmentId);
    if (
      !a ||
      !eligible(a) ||
      !f.contactId ||
      a.mauticContactId !== f.contactId ||
      a.projectId !== row.projectId
    )
      return null;
    groups.set(
      f.contactId,
      f.body.split(",").filter((k) => Object.hasOwn(topics, k)) as Topic[],
    );
  }
  return groups.size ? sellerText([...groups.values()]) : null;
}
export function meaningfulMessage(body: string) {
  return (
    !/^(?:dank(?: je| u|jewel|uwel)?|bedankt|ok(?:é|e|ay)?|prima|top|goed|is goed|super|helemaal goed|👍|🙏|thanks)[.! ,👍🙏]*$/iu.test(
      body.trim(),
    ) && /[\p{Letter}\p{Number}?]/u.test(body)
  );
}
export async function recentResponse(tx: Db, row: OfficeReview) {
  if (!row.contactId) return null;
  const messages = await tx.waMessage.findMany({
    where: {
      conversation: { mauticContactId: row.contactId },
      direction: "INBOUND",
      createdAt: { gt: row.updatedAt },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, body: true },
  });
  const reply = messages.find((x) => meaningfulMessage(x.body));
  if (reply) return "WhatsApp " + reply.id;
  const event = await tx.mauticEvent.findFirst({
    where: {
      mauticContactId: row.contactId,
      eventType: { in: ["email.received", "email.reply"] },
      occurredAt: { gt: row.updatedAt },
    },
    orderBy: { occurredAt: "desc" },
    select: { id: true },
  });
  return event ? "E-mail " + event.id : null;
}
export async function act(
  tx: Db,
  id: string,
  version: number,
  cmd: Command,
  body: string,
  actor: string,
) {
  const row = await tx.officeReview.findUniqueOrThrow({ where: { id } });
  if (row.version !== version) throw new Stale();
  const state = decide(row, cmd, body);
  if (state === "goedgekeurd") {
    if (
      !(await activeSource(tx, row)) ||
      (row.kind === "seller" && !(await feedbackText(tx, row)))
    )
      throw new Error("source");
    if (await recentResponse(tx, row)) {
      await setTaskState(
        tx,
        row,
        "open",
        "system",
        "Nieuwe reactie controleren",
      );
      await revise(tx, row, "system", "nieuwe reactie", {
        state: "controle",
        evidence: "Nieuwe reactie voor goedkeuring",
      });
      return null;
    }
  }
  const reason = {
    bewaren: "bewerkt",
    goedkeuren: "goedgekeurd",
    hervatten: "hervat",
    wachten: "wacht op klant",
    afronden: "handmatig afgerond",
    afwijzen: "afgewezen",
  }[cmd];
  if (!["bewaren", "goedkeuren"].includes(cmd))
    await setTaskState(
      tx,
      row,
      (
        {
          wachten: "wacht_op_klant",
          afgewezen: "gearchiveerd",
          afgerond: "afgerond",
        } as Record<string, string>
      )[state] || "open",
      actor,
      reason,
    );
  return revise(
    tx,
    row,
    actor,
    row.state === "rust" ? "rust beëindigd" : reason,
    { state, body, ...(row.kind === "question" ? { ownerId: actor } : {}) },
    row.sourceKey,
  );
}
