import { digest } from "@/lib/pbx/spraak";
import { callNameFilter, resolveCallNames } from "@/lib/callContactNames";
import { visibleCallHistory } from "@/lib/callHistoryFilter";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";

/**
 * GET /api/calls
 * Haal call history op met paginatie en filters
 */
export async function GET(request: NextRequest) {
  const webhook = !!process.env.N8N_WEBHOOK_SECRET && request.headers.get("x-webhook-secret")===process.env.N8N_WEBHOOK_SECRET;
  const session = webhook ? null : await auth();
  if (!webhook && !session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const searchParams = request.nextUrl.searchParams;
  const page = parseInt(searchParams.get("page") || "1");
  const limit = parseInt(searchParams.get("limit") || "50");
  const direction = searchParams.get("direction");
  const reason = searchParams.get("reason");
  const dateFrom = searchParams.get("from");
  const dateTo = searchParams.get("to");
  const search = searchParams.get("search");
  const projectId = searchParams.get("projectId");

  const where = visibleCallHistory();
  const id = session?.user?.id;
  const owner = id && id === process.env.WEBPHONE_USER_ID && (await prisma.user.findUnique({where:{id},select:{active:true}}))?.active
    ? "pbx-owner-"+digest(id) : null;

  if (direction) where.direction = direction;
  if (reason) where.reason = reason;
  if (projectId) where.projectId = projectId;

  if (dateFrom || dateTo) {
    where.timestamp = {};
    if (dateFrom) where.timestamp.gte = new Date(dateFrom);
    if (dateTo) where.timestamp.lte = new Date(dateTo + "T23:59:59.999Z");
  }

  if (search) {
    where.AND = [{ OR: [
      { callerNumber: { contains: search } },
      { callerName: { contains: search } },
      await callNameFilter(search),
      { destinationNumber: { contains: search } },
    ] }];
  }

  const effective = {AND:[where,{OR:[{NOT:{id:{startsWith:"pbxspraak-"}}},
    ...(owner ? [{destinationUser:owner}] : [])]}]};
  const [calls, total] = await Promise.all([
    prisma.call.findMany({
      where:effective,
      include: {
        project: { select: { id: true, name: true, status: true } },
        _count: { select: { notes: true } },
      },
      orderBy: { timestamp: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.call.count({where:effective}),
  ]);

  return NextResponse.json({
    calls: await resolveCallNames(calls),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}
