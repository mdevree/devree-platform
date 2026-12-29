import { allowedChance, staleChance } from "@/lib/currentChance";
import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const opportunity = await prisma.actionOpportunity.findUnique({
    where: { id },
  });
  if (!opportunity) {
    return NextResponse.json({ error: "Kans niet gevonden" }, { status: 404 });
  }
  if (!(await allowedChance(opportunity, "dismiss"))) return staleChance();

  const reason =
    typeof body.reason === "string" && body.reason.trim()
      ? `${opportunity.reason}\n\nAfgewezen: ${body.reason.trim()}`
      : opportunity.reason;

  const updated = await prisma.actionOpportunity.updateMany({
    where: { id, status: "open", updatedAt: opportunity.updatedAt },
    data: {
      status: "dismissed",
      dismissedAt: new Date(),
      reason,
    },
  });

  if (!updated.count) return staleChance();
  return NextResponse.json({
    success: true,
    opportunity: await prisma.actionOpportunity.findUnique({ where: { id } }),
  });
}
