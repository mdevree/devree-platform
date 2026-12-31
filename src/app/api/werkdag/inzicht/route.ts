import { prisma } from "@/lib/prisma";
import { identity, response, unpack } from "@/lib/werkdag/store";
import { personalCalls } from "@/lib/werkdag/day";
import { dayOf, type StoreRow, type DayCall } from "@/lib/werkdag/core";
import { measured, dayInsight } from "@/lib/werkdag/insights";
import { revenue } from "@/lib/werkdag/revenue";

export async function GET() {
  const who = await identity();
  if (!who) return response(null, 403);
  const now = Date.now(),
    today = dayOf(now);
  const data = await prisma.$queryRaw<(StoreRow & { day: string })[]>`
 SELECT day,kind,ref, CASE WHEN kind='track' THEN JSON_OBJECT(
 'start',JSON_VALUE(payload,'$.start'),'end',JSON_VALUE(payload,'$.end'),'limit',JSON_VALUE(payload,'$.limit'))
 ELSE payload END AS payload FROM workday_entries
 WHERE owner=${who.owner} AND day<=${today} AND kind IN ('block','mac','track','desktop','call','callTime','skip')
 ORDER BY day,ref`;

  const days = new Map<string, { items: StoreRow[]; calls: DayCall[] }>();
  function bucket(day: string) {
    if (!days.has(day)) days.set(day, { items: [], calls: [] });
    return days.get(day)!;
  }
  for (const r of data) {
    const value = unpack<{ start: number; end?: number; limit: number }>(
      r.payload,
    );
    const payload =
      r.kind === "track"
        ? {
            start: Number(value.start),
            limit: Number(value.limit),
            end: value.end == null ? undefined : Number(value.end),
          }
        : value;
    bucket(r.day).items.push({ ref: r.ref, kind: r.kind, payload });
  }
  const [calls, invoices] = await Promise.all([
    personalCalls(
      who.owner,
      "2000-01-01",
      data
        .filter((r) => r.kind === "call" || r.kind === "callTime")
        .map((r) => ({ ...r, payload: unpack(r.payload) })),
      false,
      today,
    ),
    prisma.projectDebiteurenInvoice.findMany({
      select: {
        projectId: true,
        debiteurenFactuurId: true,
        status: true,
        amountExclCents: true,
        paidAt: true,
        syncError: true,
      },
    }),
  ]);
  for (const c of calls) bucket(dayOf(c.start)).calls.push(c);
  const from = [...days.keys()].sort()[0] || today;
  const times = new Map<string, number>();
  for (const d of days.values()) {
    const { blocks } = measured(d.items, d.calls, now);
    for (const [id, ms] of dayInsight(blocks).projects)
      times.set(id, (times.get(id) || 0) + ms);
  }
  return response({ from, today, rows: revenue(times, invoices) });
}
