import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { activeStatuses } from "@/lib/taskReview";
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";

export async function GET(req: NextRequest) {
  if (!(await auth())) return new Response(null, { status: 401 });
  const q = req.nextUrl.searchParams;
  const filter = {
    assigneeId: q.get("assigneeId") || undefined,
    projectId: q.get("projectId") || undefined,
    category: q.get("category") || undefined,
  };
  const day = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Amsterdam",
  }).format(new Date());
  const today = new Date(day + "T00:00:00Z");
  const tomorrow = new Date(+today + 86400000);
  const active = { status: { in: activeStatuses } };
  const groups: Record<string, Prisma.TaskWhereInput> = {
    urgent: { ...active, reviewGroup: "urgent" },
    today: { ...active, dueDate: { gte: today, lt: tomorrow } },
    overdue: { ...active, dueDate: { lt: today } },
    review: { ...active, reviewGroup: "controle" },
    waiting: { status: "wacht_op_klant" },
    mail: { ...active, reviewGroup: "mail" },
    auto: { reviewGroup: "automatisch", status: "afgerond" },
  };
  const group = q.get("group") || "";
  const page = Math.max(1, Number.parseInt(q.get("page") || "1", 10) || 1);
  const counts = Object.fromEntries(
    await Promise.all(
      Object.entries(groups).map(async ([name, where]) => [
        name,
        await prisma.task.count({ where: { ...filter, ...where } }),
      ]),
    ),
  );
  const rows = Object.hasOwn(groups, group)
    ? await prisma.task.findMany({
        where: { ...filter, ...groups[group] },
        orderBy:
          group === "mail" || group === "urgent"
            ? [{ createdAt: "desc" }, { id: "desc" }]
            : group === "overdue"
              ? [{ dueDate: "desc" }, { id: "desc" }]
              : [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * 15,
        take: 15,
        select: {
          id: true,
          title: true,
          status: true,
          updatedAt: true,
          explanation: true,
          evidenceKey: true,
          projectId: true,
          dueDate: true,
          completedAt: true,
          assignee: { select: { name: true } },
        },
      })
    : [];
  const history = rows.length
    ? await prisma.taskHistory.findMany({
        where: { taskId: { in: rows.map((r) => r.id) } },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const sources = await prisma.taxatieMailArchive.findMany({
    where: {
      id: {
        in: rows.flatMap((r) =>
          r.evidenceKey?.match(/^(archive|nwwi):/)
            ? [r.evidenceKey.split(":")[1]]
            : [],
        ),
      },
    },
    select: { id: true, subject: true, receivedAt: true, archiveStatus: true },
  });
  const last = await prisma.appSetting.findUnique({
    where: { key: "last_task_review" },
  });
  return Response.json(
    {
      counts,
      rows: rows.map((r) => ({
        ...r,
        source: sources.find((s) => r.evidenceKey?.endsWith(":" + s.id)),
        history: history.filter((h) => h.taskId === r.id),
      })),
      last: last?.value,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
