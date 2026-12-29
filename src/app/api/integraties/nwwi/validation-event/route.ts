import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { knowledgeAccess } from "@/lib/knowledge/auth";

export async function POST(request: NextRequest) {
  if (!(await knowledgeAccess(request, true)))
    return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  const body = (await request.json()) as {
    archiveId?: string;
    taxcode?: string;
    validationId?: string;
    projectId?: string;
    address?: string;
    postcode?: string;
    occurredAt?: string;
    subject?: string;
  };
  if (!body.archiveId)
    return NextResponse.json({ error: "archiveId ontbreekt" }, { status: 400 });
  // Alleen een signaal. De gezamenlijke controle leest zelf het mailarchief
  // en Notion. Een webhook mag geen rapport kiezen of een registratie overschrijven.
  const event = await prisma.knowledgeValidationEvent.upsert({
    where: { archiveId: body.archiveId },
    create: {
      archiveId: body.archiveId,
      eventType: "NWWI_EVENT",
      matchStatus: "UNMATCHED",
      details: body,
    },
    update: {},
  });
  return NextResponse.json({
    success: true,
    matched: event.matchStatus === "MATCHED",
    activated: false,
    eventId: event.id,
    notionPageId: null,
    validatedAt: null,
  });
}
