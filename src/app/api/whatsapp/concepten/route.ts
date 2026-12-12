import {logChange} from "@/lib/office/audit";
import { NextRequest, NextResponse } from "next/server";
import { getContact } from "@/lib/mautic";
import { prisma } from "@/lib/prisma";
import { sameWhatsAppMobileOrigin, whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { ensureThread } from "@/lib/whatsappReplies";
import { TEAM_PURPOSE, teamDraftInput, teamPhone } from "@/lib/whatsappTeamDraft";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: NextRequest) {
  if (!sameWhatsAppMobileOrigin(req)) return error("Ongeldige herkomst.", 403);
  const actor = await whatsappMobileActor();
  if (!actor) return error("Log opnieuw in.", 401);
  const input = teamDraftInput(await req.json().catch(() => null));
  if (!input) return error("Controleer het telefoonnummer en de berichttekst.", 400);

  const { recipientPhone, contactId, conversationId, body } = input;
  let recipientName = input.recipientName;
  let mauticContactId = contactId ?? null;
  if (conversationId) {
    const chat = await prisma.waConversation.findUnique({ where: { id: conversationId } });
    const digits = chat?.waPhone.match(/^(\d+)@(?:s\.whatsapp\.net|c\.us)$/)?.[1];
    if (!chat || !digits || "+" + digits !== recipientPhone) {
      return error("Het nummer komt niet overeen met dit gesprek. Open het gesprek opnieuw.", 409);
    }
    recipientName = chat.waName;
    mauticContactId = chat.mauticContactId;
  } else if (contactId) {
    const contact = await getContact(contactId).catch(() => null);
    if (!contact || Number(contact.id) !== contactId || teamPhone(contact.mobile || contact.phone) !== recipientPhone) {
      return error("We konden het nummer niet bevestigen. Open de contactkaart opnieuw.", 409);
    }
    recipientName = [contact.firstname, contact.lastname].filter(Boolean).join(" ");
  }

  const result = await prisma.$transaction(async (tx) => {
    // Serialize concurrent saves for this office number, including new conversations.
    await ensureThread(tx, "office", recipientPhone.slice(1) + "@c.us");
    const existing = await tx.followUpDraft.findFirst({
      where: {
        channel: "whatsapp", purpose: TEAM_PURPOSE, recipientPhone, sentAt: null,
        status: { in: ["draft", "approved", "failed", "sending", "uncertain"] },
      },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };
    const draft = await tx.followUpDraft.create({
      data: {
        channel: "whatsapp", status: "draft", purpose: TEAM_PURPOSE, body,
        recipientName: recipientName?.trim().slice(0, 191) || recipientPhone,
        recipientPhone, mauticContactId, waConversationId: conversationId ?? null,
        createdBy: actor.name, links: { authorUserId: actor.id },
      },
    });
    await logChange(tx,"concept",draft.id,actor.id,"aangemaakt",null,draft);
    return { id: draft.id, created: true };
  });
  const id = "followup-" + result.id;
  return result.created
    ? NextResponse.json({ id }, { status: 201 })
    : NextResponse.json({ id, error: "Er staat al een kantoorconcept voor dit nummer. Je tekst is niet opgeslagen." }, { status: 409 });
}
