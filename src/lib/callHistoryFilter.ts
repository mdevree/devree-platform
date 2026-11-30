import type { Prisma } from "@prisma/client";

export function visibleCallHistory(now = new Date()): Prisma.CallWhereInput {
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000);
  return { OR: [
    { status: "ended" },
    { status: { in: ["ringing", "in-progress"] }, updatedAt: { gte: cutoff } },
  ] };
}
