import { configure, readOptions } from "@/lib/office/rollout";
import { proposalQuestion } from "@/lib/office/questions";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  sameWhatsAppMobileOrigin,
  whatsappMobileActor,
} from "@/lib/whatsappMobileAccess";
import {
  act,
  commands,
  activeSource,
  feedbackText,
  recentResponse,
} from "@/lib/office/decisions";
import { Stale } from "@/lib/office/work";
import { logChange } from "@/lib/office/audit";
import { reviewEmail } from "@/lib/listingSearch";
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const conflict = () =>
  reply(
    { error: "De actie of het dossier is gewijzigd. Open de nieuwste versie." },
    409,
  );
export async function GET(req: NextRequest) {
  const actor = await whatsappMobileActor();
  if (!actor) return reply({ error: "Log opnieuw in." }, 401);
  const q = req.nextUrl.searchParams,
    id = q.get("id"),
    mode = q.get("lijst") || "werk";
  const admin = actor.email.toLowerCase() === reviewEmail;
  const filter = id
    ? { id }
    : q.get("afspraak")
      ? { appointmentId: q.get("afspraak")! }
      : q.get("taak")
        ? { taskId: q.get("taak")! }
        : q.get("project")
          ? { projectId: q.get("project")! }
          : mode === "wacht"
            ? { state: { in: ["wachten", "rust"] } }
            : mode === "archief"
              ? { state: { in: ["afgerond", "afgewezen"] } }
              : { state: { in: ["controle", "open", "goedgekeurd"] } };
  const where = { ...filter, kind: { notIn: ["feedback", "origin", "zoekadvies"] } };
  const page = Math.min(10000, Math.max(1, Number(q.get("pagina")) || 1));
  const [rows, count, enabled] = await Promise.all([
    prisma.officeReview.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (Math.floor(page) - 1) * 30,
      take: 30,
    }),
    prisma.officeReview.count({ where }),
    prisma.appSetting.findUnique({ where: { key: "office_review_enabled" } }),
  ]);
  const [tasks, users, changes] = await Promise.all([
    prisma.task.findMany({
      where: { id: { in: rows.flatMap((r) => (r.taskId ? [r.taskId] : [])) } },
      select: { id: true, dueDate: true, status: true },
    }),
    prisma.user.findMany({ select: { id: true, name: true } }),
    id && rows[0]
      ? prisma.officeChange.findMany({
          where: {
            OR: [
              { domain: "opvolging", recordId: id },
              ...(rows[0].taskId
                ? [{ domain: "taak", recordId: rows[0].taskId }]
                : []),
              ...(rows[0].appointmentId
                ? [{ domain: "verslag", recordId: rows[0].appointmentId }]
                : []),
            ],
          },
          orderBy: { id: "desc" },
        })
      : [],
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const result = await Promise.all(
    rows.map(async (r) => ({
      ...r,
      question: await proposalQuestion(prisma, r),
      owner: names.get(r.ownerId) || "Kantoor",
      due: tasks.find((t) => t.id === r.taskId)?.dueDate ?? null,
      summary: r.kind === "seller" ? await feedbackText(prisma, r) : null,
      sourceOk: ["afgerond", "afgewezen", "rust"].includes(r.state)
        ? false
        : await activeSource(prisma, r),
    })),
  );
  return reply({
    rows: result,
    admin,
    options: admin ? await readOptions(prisma) : null,
    count,
    enabled: enabled?.value !== false,
    changes: changes.map((e) => ({
      ...e,
      actor: names.get(e.actor) || e.actor,
    })),
  });
}
export async function POST(req: NextRequest) {
  const actor = await whatsappMobileActor();
  if (!actor || !sameWhatsAppMobileOrigin(req))
    return reply({ error: "Log opnieuw in." }, 403);
  const data = await req.json().catch(() => null);
  if (data?.cmd === "instellen") {
    if (actor.email.toLowerCase() !== reviewEmail)
      return reply({ error: "Geen rechten." }, 403);
    return (await prisma.$transaction((tx) =>
      configure(tx, data.options, actor.id),
    ))
      ? reply({ ok: true })
      : conflict();
  }
  if (
    data?.cmd === "automatisch" &&
    actor.email.toLowerCase() === reviewEmail &&
    typeof data.enabled === "boolean"
  ) {
    await prisma.$transaction(async (tx) => {
      const key = "office_review_enabled",
        old = await tx.appSetting.findUnique({ where: { key } });
      await tx.appSetting.upsert({
        where: { key },
        create: { key, value: data.enabled },
        update: { value: data.enabled },
      });
      await logChange(
        tx,
        "instelling",
        key,
        actor.id,
        "achtergrondcontrole",
        { enabled: old?.value !== false },
        { enabled: data.enabled },
      );
    });
    return reply({ ok: true });
  }
  if (
    !data ||
    typeof data.id !== "string" ||
    !Number.isSafeInteger(data.version) ||
    !(commands.includes(data.cmd) || data.cmd === "overname")
  )
    return reply({ error: "Ongeldige actie." }, 400);
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (data.cmd === "overname") {
        const row = await tx.officeReview.findFirstOrThrow({
          where: {
            id: data.id,
            version: data.version,
            state: "goedgekeurd",
            kind: { in: ["promise", "check", "wait", "seller", "question"] },
          },
        });
        if (
          !(await activeSource(tx, row)) ||
          (await recentResponse(tx, row)) ||
          (row.kind === "seller" && !(await feedbackText(tx, row)))
        )
          throw new Stale();
        await tx.officeChange.create({
          data: {
            actor: actor.id,
            recordId: row.id,
            domain: "opvolging",
            action: "vrijgegeven voor kopiëren",
            source: row.sourceKey,
            changes: { version: { van: null, naar: row.version } },
          },
        });
        return { body: row.body };
      }
      return act(tx, data.id, data.version, data.cmd, data.body, actor.id);
    });
    return result ? reply(result) : conflict();
  } catch (e) {
    if (
      e instanceof Stale ||
      (e instanceof Error && e.message === "source") ||
      (e &&
        typeof e === "object" &&
        "code" in e &&
        ["P2025", "P2034"].includes(String(e.code)))
    )
      return conflict();
    return reply(
      { error: "Opslaan niet bevestigd. Controleer de historie." },
      503,
    );
  }
}
