import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAuthorized } from "@/lib/apiAuth";
import { customerName } from "@/lib/whatsappIdentity";
import { toWhatsAppJid } from "@/lib/phone";

export async function GET(req: NextRequest) {
  if (!await isAuthorized(req)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const status = (searchParams.get("status") ?? "OPEN") as "OPEN" | "CLOSED";

  const conversations = await prisma.waConversation.findMany({
    where: { status },
    orderBy: { lastMessageAt: "desc" },
    include: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  return NextResponse.json(conversations);
}

export async function POST(req: NextRequest) {
  if (!await isAuthorized(req)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const waPhone = typeof body.phone === "string" ? toWhatsAppJid(body.phone) : null;
  const rawId = body.mauticContactId;
  const mauticContactId = rawId == null ? null : Number(rawId);
  if (mauticContactId !== null && (!/^[1-9]\d*$/.test(String(rawId)) || !Number.isSafeInteger(mauticContactId))) {
    return NextResponse.json({ error: "Ongeldig contactnummer" }, { status: 400 });
  }
  const waName = typeof body.name === "string" && body.name.trim()
    ? customerName(body.name)
    : null;

  if (!waPhone) {
    return NextResponse.json({ error: "Geen geldig telefoonnummer" }, { status: 400 });
  }

  const existing = await prisma.waConversation.findFirst({ where: { waPhone }, orderBy: { createdAt: "desc" } });
  if (existing?.mauticContactId && mauticContactId && existing.mauticContactId !== mauticContactId) {
    return NextResponse.json({ error: "Dit nummer is al aan een ander contact gekoppeld. Controleer de kaart." }, { status: 409 });
  }
  const conversation = existing
    ? await prisma.waConversation.update({
        where: { id: existing.id, mauticContactId: existing.mauticContactId },
        data: {
          status: "OPEN",
          waName: customerName(existing.waName) || (existing.mauticContactId && !mauticContactId ? null : waName),
          mauticContactId: existing.mauticContactId ?? mauticContactId,
          lastMessageAt: existing.lastMessageAt,
        },
      })
    : await prisma.waConversation.create({
        data: {
          waPhone,
          waName,
          mauticContactId,
          status: "OPEN",
        },
      });

  return NextResponse.json(conversation);
}
