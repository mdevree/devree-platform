import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  sameWhatsAppMobileOrigin,
  whatsappMobileActor,
} from "@/lib/whatsappMobileAccess";
import { visiblePurposes, mayRelease } from "@/lib/office/draft";
import { FollowUpDraftConflict, sendFollowUpDraft } from "@/lib/aiBelassistent";
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await whatsappMobileActor();
  if (!actor || !sameWhatsAppMobileOrigin(req))
    return NextResponse.json({ error: "Log opnieuw in." }, { status: 403 });
  const { id } = await params;
  const data = await req.json().catch(() => null);
  const draft = await prisma.followUpDraft.findFirst({
    where: { id, ...visiblePurposes(actor.email) },
  });
  if (
    !draft ||
    data?.confirm !== true ||
    typeof data.version !== "string" ||
    !mayRelease(draft, actor.id, new Date(data.version))
  )
    return NextResponse.json(
      { error: "Keur de actuele versie eerst goed." },
      { status: 409 },
    );
  try {
    const result = await sendFollowUpDraft(
      id,
      actor.email,
      actor.email,
      draft.updatedAt,
    );
    return NextResponse.json(result, {
      status: result.status === "sent" ? 200 : 502,
    });
  } catch (e) {
    if (e instanceof FollowUpDraftConflict)
      return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }
}
