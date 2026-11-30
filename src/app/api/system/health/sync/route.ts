import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";

async function statusCounts<T extends { status: string; _count: { _all: number } }>(rows: T[]) {
  return Object.fromEntries(rows.map((row) => [row.status, row._count._all]));
}

export async function GET(request: NextRequest) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    eventCounts,
    quarantineCounts,
    latestEvents,
    latestQuarantine,
    realworksTasks,
    taxatieTasks,
    woningTasks,
    recentFailedRelationTasks,
    latestBackupCapture,
  ] = await Promise.all([
    prisma.realworksSyncEvent.groupBy({
      by: ["status"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.realworksSyncQuarantine.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.realworksSyncEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        eventType: true,
        status: true,
        ignoredReason: true,
        email: true,
        rcode: true,
        systemid: true,
        extensionVersion: true,
        createdAt: true,
      },
    }),
    prisma.realworksSyncQuarantine.findMany({
      where: { status: "open" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        reason: true,
        severity: true,
        eventType: true,
        email: true,
        rcode: true,
        systemid: true,
        extensionVersion: true,
        createdAt: true,
      },
    }),
    prisma.realworksTask.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.realworksTaxatieTask.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.realworksWoningTask.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.realworksTask.findMany({
      where: { status: "failed" },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { error: true, updatedAt: true },
    }),
    prisma.realworksBackupCapture.findFirst({
      orderBy: { receivedAt: "desc" },
      select: { source: true, url: true, receivedAt: true },
    }),
  ]);

  const openQuarantine = quarantineCounts.find((row) => row.status === "open")?._count._all ?? 0;
  const failedEvents = eventCounts.find((row) => row.status === "failed")?._count._all ?? 0;
  const queues = {
    relation: await statusCounts(realworksTasks),
    taxatie: await statusCounts(taxatieTasks),
    woning: await statusCounts(woningTasks),
  };
  const failedTasks = Object.values(queues).reduce((total, queue) => total + (queue.failed ?? 0), 0);
  const health = openQuarantine > 0 || failedEvents > 0 || failedTasks > 0 ? "attention" : "ok";

  const relationFailureReasons: Record<string, number> = {};
  for (const { error } of recentFailedRelationTasks) {
    // The browser error can contain customer data from a Realworks response.
    const reason = error?.startsWith("Geen gecachede formulierdata") ? "Formulier ontbreekt"
      : error?.startsWith("Verouderde cache") ? "Formuliercache verouderd"
      : error?.startsWith("Sessie verlopen") ? "Sessie verlopen"
      : error?.startsWith("Fetch mislukt") ? "Verbindingsfout"
      : error?.startsWith("Realworks antwoordde") ? "Realworks gaf een HTTP-fout"
      : "Onbekende oorzaak";
    relationFailureReasons[reason] = (relationFailureReasons[reason] ?? 0) + 1;
  }

  return NextResponse.json({
    health,
    since: since.toISOString(),
    eventCounts24h: await statusCounts(eventCounts),
    quarantineCounts: await statusCounts(quarantineCounts),
    queues,
    relationFailures: {
      sampled: recentFailedRelationTasks.length,
      latestAt: recentFailedRelationTasks[0]?.updatedAt ?? null,
      reasons: relationFailureReasons,
    },
    latestEvents,
    latestQuarantine,
    latestBackupCapture,
  });
}
