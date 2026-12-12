import { createHash } from "node:crypto";
import { checkIfEnabled } from "@/lib/taskReview";
import { outcomes } from "@/lib/taskRules";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * POST /api/taken/webhook
 * Ontvang taken data van n8n (Notion sync)
 * Acties: create, update, delete
 */
export async function POST(request: NextRequest) {
  try {
    // Webhook secret verificatie
    const webhookSecret = request.headers.get("x-webhook-secret");
    if (
      !process.env.N8N_WEBHOOK_SECRET ||
      webhookSecret !== process.env.N8N_WEBHOOK_SECRET
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const payload = await request.json();
    const data = payload.body || payload;

    const action = data.action;
    if (!action || !["create", "update", "delete"].includes(action)) {
      return NextResponse.json(
        { error: "action is verplicht (create/update/delete)" },
        { status: 400 },
      );
    }

    // Resolve assignee email naar user ID
    let assigneeId: string | null = null;
    if (data.assigneeEmail) {
      const user = await prisma.user.findUnique({
        where: { email: data.assigneeEmail },
      });
      if (!user) {
        return NextResponse.json(
          { error: `Gebruiker niet gevonden: ${data.assigneeEmail}` },
          { status: 400 },
        );
      }
      assigneeId = user.id;
    }

    // Resolve project notionPageId naar project ID
    let projectId: string | null = null;
    if (data.projectNotionPageId) {
      const project = await prisma.project.findUnique({
        where: { notionPageId: data.projectNotionPageId },
      });
      if (project) {
        projectId = project.id;
      }
    } else if (data.projectId) {
      projectId = data.projectId;
    }

    // CREATE
    if (action === "create") {
      if (!data.title) {
        return NextResponse.json(
          { error: "title is verplicht bij create" },
          { status: 400 },
        );
      }

      // Als er geen assignee is, pak de eerste manager
      if (!assigneeId) {
        const defaultUser = await prisma.user.findFirst({
          where: { role: "manager", active: true },
        });
        if (!defaultUser) {
          return NextResponse.json(
            { error: "Geen standaard gebruiker gevonden" },
            { status: 400 },
          );
        }
        assigneeId = defaultUser.id;
      }

      // De matchroute beheert de controletaak, ook bij dubbel afgeleverde n8n-berichten.
      if (
        data.title.startsWith("Controleer taxatiemail:") &&
        data.description?.startsWith(
          "Taxatiemail kon niet automatisch worden gekoppeld.",
        )
      ) {
        return NextResponse.json({
          success: true,
          action: "managed_by_archive",
        });
      }
      const acceptance =
        !!projectId &&
        data.title.startsWith("Taxatie acceptatie:") &&
        data.description?.startsWith("NWWI taxatieaanvraag ontvangen.");
      const contactId =
        Number(data.contactId) > 0 &&
        Number.isSafeInteger(Number(data.contactId))
          ? Number(data.contactId)
          : null;
      const taskKind = acceptance
        ? "accept"
        : typeof data.taskKind === "string" &&
            Object.hasOwn(outcomes, data.taskKind)
          ? data.taskKind
          : null;
      const subjectId =
        typeof data.subjectId === "string" ? data.subjectId : null;
      const hash = (value: unknown) =>
        createHash("sha256").update(JSON.stringify(value)).digest("hex");
      const sourceKey = acceptance
        ? "accept:" + projectId
        : data.notionPageId
          ? "notion:" + hash(data.notionPageId)
          : data.sourceKey
            ? "event:" +
              hash([data.sourceKey, projectId, contactId, taskKind, subjectId])
            : "mail:" +
              hash([
                data.title,
                data.description,
                projectId,
                contactId,
                data.dueDate?.slice(0, 10),
              ]);
      const legacy =
        acceptance || data.notionPageId
          ? await prisma.task.findFirst({
              where: acceptance
                ? { projectId, title: { startsWith: "Taxatie acceptatie:" } }
                : { notionPageId: data.notionPageId },
            })
          : null;
      const task =
        legacy ??
        (await prisma.task.upsert({
          where: { sourceKey },
          update: {},
          create: {
            sourceKey,
            taskKind,
            subjectId,
            contactId,
            title: data.title,
            description: data.description || null,
            priority: data.priority || "normaal",
            category: data.category || null,
            dueDate: data.dueDate ? new Date(data.dueDate) : null,
            assigneeId,
            creatorId: assigneeId,
            projectId,
            notionPageId: data.notionPageId || null,
          },
        }));
      void checkIfEnabled(task.id);
      return NextResponse.json(
        { success: true, task: { id: task.id }, action: "registered" },
        { status: 201 },
      );
    }

    // UPDATE
    if (action === "update") {
      // Zoek taak op ID of notionPageId
      let task = null;
      if (data.id) {
        task = await prisma.task.findUnique({ where: { id: data.id } });
      } else if (data.notionPageId) {
        task = await prisma.task.findFirst({
          where: { notionPageId: data.notionPageId },
        });
      }

      if (!task) {
        return NextResponse.json(
          { error: "Taak niet gevonden" },
          { status: 404 },
        );
      }

      // Een taalmodel mag geen status, eigenaar of dossier zonder bewijs overschrijven.
      if (
        !["open", "bezig", "wacht_op_klant"].includes(task.status) ||
        task.manualAt ||
        task.taskKind === "archive" ||
        task.title.startsWith("Controleer taxatiemail:")
      )
        return NextResponse.json({ success: true, action: "preserved" });
      const explanation = (
        "Mailanalyse stelt voor: " +
        [data.status, data.title, data.description, data.dueDate]
          .filter(Boolean)
          .join(" · ")
      ).slice(0, 800);
      const review = await prisma.task.updateMany({
        where: { id: task.id, updatedAt: task.updatedAt },
        data: {
          reviewGroup: "controle",
          explanation,
          evidenceKey:
            "mail:" + createHash("sha256").update(explanation).digest("hex"),
        },
      });
      void checkIfEnabled(task.id);
      return NextResponse.json({
        success: !!review.count,
        action: "review",
        task: { id: task.id },
      });
    }

    if (action === "delete")
      return NextResponse.json(
        { error: "Verwijder taken handmatig in het kantoorplatform." },
        { status: 409 },
      );

    return NextResponse.json({ error: "Ongeldige actie" }, { status: 400 });
  } catch (error) {
    console.error("Taken webhook fout:", error);
    return NextResponse.json({ error: "Interne serverfout" }, { status: 500 });
  }
}
