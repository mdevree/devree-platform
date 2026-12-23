import {outcomes,prefix,reasonFilter} from "@/lib/pbx/uitkomst";
import { missingPeer, phoneHints } from "@/lib/pbx/phoneCards";
import { automaticSpeechIds, speechAccess, speechLinks } from "@/lib/pbx/spraakView";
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
  const telephoneView = searchParams.get("weergave") === "telefonie";
  const { owner, shared } = await speechAccess(session?.user?.id, telephoneView && !webhook);

  if (direction) where.direction = direction;
  const showDesk=telephoneView && !webhook;
  const filtered=showDesk && reason ? outcomes(await prisma.pbxEvent.findMany({
    where:{id:{startsWith:prefix}},select:{id:true,callId:true}
  })) : null;
  if (reason && !filtered) where.reason = reason;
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

  const viewer = shared || owner;
  const [attached, automaticIds] = await Promise.all([
    viewer ? speechLinks(viewer) : null,
    shared ? automaticSpeechIds(shared) : new Set<string>(),
  ]);
  const visiblePairs = [...(attached ?? [])].filter(([, pbx]) => owner || automaticIds.has(pbx.id));
  const hidden = visiblePairs.map(([, pbx]) => pbx.id);
  if (search && /^pbx(?: 201)?$/i.test(search.trim()) && visiblePairs.length) {
    where.AND = [{OR:[{id:{in:visiblePairs.map(([id]) => id)}},{contactName:{contains:search}},
      {callerName:{contains:search}},await callNameFilter(search)]}];
  }
  const effective = {AND:[where,...(filtered && reason ? [reasonFilter(filtered,reason)] : []),...(hidden.length?[{id:{notIn:hidden}}]:[]),{OR:[{NOT:{id:{startsWith:"pbxspraak-"}}},
    ...(owner ? [{destinationUser:owner}] : []),
    ...(!owner && automaticIds.size ? [{id:{in:[...automaticIds]}}] : [])]}]};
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

  const actual=filtered ?? (showDesk ? outcomes(await prisma.pbxEvent.findMany({
    where:{id:{in:calls.map(c=>prefix+c.id)}},select:{id:true,callId:true}
  })) : new Map<string,string>());
  for(const c of calls) c.reason=actual.get(c.id) ?? c.reason;
  const numbers = calls.map(call => {
    if (!telephoneView || !shared || webhook) return null;
    const pair = attached?.get(call.id);
    return missingPeer(call, automaticIds.has(call.id) || Boolean(pair && automaticIds.has(pair.id)));
  });
  const [named, hints] = await Promise.all([resolveCallNames(calls), phoneHints(numbers)]);
  return NextResponse.json({
    calls: named.map((call,index) => {
      const pair = attached?.get(call.id);
      if (!telephoneView || !shared) {
        return owner && pair ? { ...call, private201: { id: pair.id, notes: pair._count.notes } } : call;
      }
      const linkedAutomatic = pair && automaticIds.has(pair.id);
      const standaloneAutomatic = automaticIds.has(call.id);
      const readOnly201 = standaloneAutomatic && !owner;
      const private201 = owner && pair ? { id: pair.id, notes: pair._count.notes - (linkedAutomatic ? 1 : 0) } : undefined;
      return {
        ...call,
        phoneCards: hints.get(numbers[index] ?? ""),
        ...(readOnly201 ? { destinationUser: null } : {}),
        _count: { notes: readOnly201 ? 1 : call._count.notes + (linkedAutomatic ? 1 : 0) },
        ...(readOnly201 ? { readOnly201: true } : {}),
        ...(private201 ? { private201 } : {}),
      };
    }),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  },{headers:{"Cache-Control":"private, no-store"}});
}
