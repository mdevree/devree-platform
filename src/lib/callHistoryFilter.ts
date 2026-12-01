import { normalizePhoneNumber } from "@/lib/phone";
import type { Prisma } from "@prisma/client";

export function visibleCallHistory(now = new Date()): Prisma.CallWhereInput {
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000);
  return { OR: [
    { status: "ended" },
    { status: { in: ["ringing", "in-progress"] }, updatedAt: { gte: cutoff } },
  ] };
}

export function callSearch(query: string, nameFilter: Prisma.CallWhereInput): Prisma.CallWhereInput {
  if (!query) return {};
  const numbers = new Set([query]);
  if (/^[+()\d .-]+$/.test(query)) {
    const compact = query.replace(/[() .-]/g, "").replace(/^00/, "+");
    numbers.add(compact);
    if (/^(?:\+31|0)[1-9]\d{8}$/.test(compact)) {
      for (const number of Object.values(normalizePhoneNumber(compact))) numbers.add(number);
    }
  }
  return { OR: [
    nameFilter, { callerName: { contains: query } },
    { project: { name: { contains: query } } },
    ...Array.from(numbers).flatMap(number => [
      { callerNumber: { contains: number } }, { destinationNumber: { contains: number } },
    ]),
  ] };
}
