import { activeOpportunityIds } from "@/lib/activeOpportunities";
import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const status = request.nextUrl.searchParams.get("status") || "open";
  const limit = Number.parseInt(
    request.nextUrl.searchParams.get("limit") || "100",
    10,
  );
  const ids = await activeOpportunityIds();
  const skip = Math.max(
    0,
    Number.parseInt(request.nextUrl.searchParams.get("offset") || "0", 10) || 0,
  );
  const opportunities = await prisma.actionOpportunity.findMany({
    where:
      status === "all"
        ? {}
        : status === "open"
          ? { id: { in: ids }, status }
          : { status },
    skip,
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: Number.isFinite(limit) ? limit : 100,
  });

  const counts = await prisma.actionOpportunity.groupBy({
    by: ["status"],
    _count: { status: true },
  });

  return NextResponse.json(
    {
      opportunities,
      active: opportunities.filter((o) => ids.includes(o.id)).map((o) => o.id),
      total:
        status === "open"
          ? ids.length
          : counts
              .filter((c) => status === "all" || status === c.status)
              .reduce((a, c) => a + c._count.status, 0),
      counts: {
        ...Object.fromEntries(counts.map((c) => [c.status, c._count.status])),
        open: ids.length,
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
