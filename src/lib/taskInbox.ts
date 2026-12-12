import { prisma } from "./prisma";
import { mailGroup, isRoutineNotice } from "./taskRules";
import type { TaxatieMailArchive } from "@prisma/client";

export async function ensureMailReview(a: TaxatieMailArchive) {
  const sourceKey = "archive:" + a.id;
  const task = await prisma.task.findUnique({ where: { sourceKey } });
  if (task) return task;
  const owner =
    (await prisma.user.findFirst({
      where: { active: true, email: "info@devreemakelaardij.nl" },
    })) ??
    (await prisma.user.findFirst({ where: { active: true, role: "manager" } }));
  if (!owner) throw new Error("Geen behandelaar beschikbaar");
  const group =
    a.archiveStatus === "failed" ? "urgent" : mailGroup(a.subject ?? "");
  const routine = isRoutineNotice(a);
  return prisma.task.upsert({
    where: { sourceKey },
    update: {},
    create: {
      sourceKey,
      ...(routine
        ? {
            status: "gearchiveerd",
            checkedAt: new Date(),
            explanation:
              "Systeembericht zonder dossier. De oorspronkelijke mail blijft bewaard.",
            evidenceKey: sourceKey,
          }
        : {}),
      taskKind: "archive",
      subjectId: a.id,
      category: "taxatie",
      reviewGroup: group,
      priority: group === "urgent" ? "hoog" : "normaal",
      title: ("Controleer taxatiemail: " + (a.subject || a.messageId)).slice(
        0,
        191,
      ),
      projectId: a.projectId,
      assigneeId: owner.id,
      creatorId: owner.id,
      description: [
        "Dossierkoppeling controleren",
        a.subject,
        a.fromEmail,
        a.receivedAt?.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" }),
        a.error,
      ]
        .filter(Boolean)
        .join("\n"),
    },
  });
}
