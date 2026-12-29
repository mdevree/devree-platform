import { enqueuePreferenceMessage } from "@/lib/whatsappPreferenceWorker";
import { NextRequest, NextResponse } from "next/server";
import { applyReceipt, receiveReceipt } from "@/lib/pbx/receipts";
import { reconcilePbxOutgoing } from "@/lib/pbx/outbox";
import { prisma } from "@/lib/prisma";
import { addContactPoints } from "@/lib/mautic";
import { phoneCandidates } from "@/lib/phoneContactSave";
import { officeChatIdentity } from "@/lib/whatsappIdentity";
import { normalizeWhatsAppMessageId } from "@/lib/whatsapp-message-id";
import { processWahaReplyEvent } from "@/lib/whatsappReplies";
import { getWahaOfficeChatId, getWahaReplyEvent, isWhatsAppReplyEnabled } from "@/lib/whatsappReplyEvents";

// Zet WHATSAPP_WEBHOOK_DEBUG=1 om binnenkomende events gestructureerd te loggen
// (event-type, afzender, secret-match) tijdens het diagnosticeren van de inbox.
const DEBUG = process.env.WHATSAPP_WEBHOOK_DEBUG === "1";

type EvolutionMessage = {
  key?: {
    remoteJid?: string;
    fromMe?: boolean;
    id?: string;
  };
  pushName?: string;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
    imageMessage?: { caption?: string };
    videoMessage?: { caption?: string };
    documentMessage?: { caption?: string; fileName?: string };
    audioMessage?: unknown;
    stickerMessage?: unknown;
  };
  messageType?: string;
};

type NormalizedWhatsAppMessage = {
  waPhone: string;
  waName?: string;
  body: string;
  providerMsgId?: string;
  fromMe: boolean;
};

function getEvolutionMessage(data: unknown): EvolutionMessage | null {
  if (!data || typeof data !== "object") return null;

  const maybeRecord = data as Record<string, unknown>;
  if (Array.isArray(maybeRecord.messages) && maybeRecord.messages[0]) {
    return getEvolutionMessage(maybeRecord.messages[0]);
  }

  if (Array.isArray(data) && data[0]) {
    return getEvolutionMessage(data[0]);
  }

  if (maybeRecord.message && typeof maybeRecord.message === "object" && "key" in maybeRecord.message) {
    return maybeRecord.message as EvolutionMessage;
  }

  if (maybeRecord.key && typeof maybeRecord.key === "object") {
    return maybeRecord as EvolutionMessage;
  }

  return null;
}

function getMessageText(msg: EvolutionMessage): string {
  const message = msg.message;
  const text =
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    message?.documentMessage?.caption;

  if (text) return text;
  if (message?.documentMessage?.fileName) return `[document: ${message.documentMessage.fileName}]`;
  if (message?.audioMessage) return "[audio bericht]";
  if (message?.stickerMessage) return "[sticker]";
  if (msg.messageType) return `[${msg.messageType}]`;
  return "[media bericht]";
}

function toStorageJid(jid: string): string {
  if (jid.endsWith("@c.us")) return jid.replace("@c.us", "@s.whatsapp.net");
  return jid;
}

function getStringValue(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value ? value : null;
}

function getWahaMessage(body: unknown): NormalizedWhatsAppMessage | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const payload = record.payload as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== "object") return null;

  const fromMe = payload.fromMe === true;
  const data = payload._data as Record<string, unknown> | undefined;
  const chatId = getWahaOfficeChatId(payload);

  if (!chatId) return null;

  return {
    waPhone: toStorageJid(chatId),
    waName: payload.fromMe !== false ? undefined :
      data && getStringValue(data, "pushName")
        ? getStringValue(data, "pushName") ?? undefined
        : data && getStringValue(data, "notifyName")
          ? getStringValue(data, "notifyName") ?? undefined
          : undefined,
    body:
      typeof payload.body === "string" && payload.body
        ? payload.body
        : payload.hasMedia
          ? "[media bericht]"
          : "[bericht]",
    providerMsgId: typeof payload.id === "string" ? normalizeWhatsAppMessageId(payload.id) : undefined,
    fromMe,
  };
}

function normalizeWebhookMessage(
  event: string,
  body: unknown
): NormalizedWhatsAppMessage | null {
  const record = body as Record<string, unknown>;

  if (event === "message" || event === "message.any") {
    return getWahaMessage(body);
  }

  if (event !== "messages.upsert") {
    return null;
  }

  const msg = getEvolutionMessage(record.data);
  if (!msg) return null;

  return {
    waPhone: msg.key?.remoteJid ?? "",
    waName: msg.key?.fromMe === false ? msg.pushName : undefined,
    body: getMessageText(msg),
    providerMsgId: msg.key?.id ?? undefined,
    fromMe: msg.key?.fromMe === true,
  };
}

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-webhook-secret");
  const expectedSecret =
    process.env.WHATSAPP_WEBHOOK_SECRET || process.env.EVOLUTION_WEBHOOK_SECRET;
  const secretMatch = !expectedSecret || secret === expectedSecret;

  const body = await req.json();

  // Evolution stuurt het event afhankelijk van versie/config als
  // "messages.upsert" óf "MESSAGES_UPSERT". Normaliseer naar dotted-lowercase.
  const event = String(body?.event ?? "")
    .toLowerCase()
    .replace(/_/g, ".");

  const normalized = normalizeWebhookMessage(event, body);

  if (DEBUG) {
    console.log("[wa-webhook]", {
      rawEvent: body?.event,
      event,
      from: normalized?.waPhone,
      fromMe: normalized?.fromMe,
      secretMatch,
    });
  }

  if (expectedSecret && secret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (event === "message.ack") {
    const payload = body.payload;
    if (payload && typeof payload.id === "string") {
      const ack = Number(payload.ack);
      await receiveReceipt(payload.id, ack);
    }
    return NextResponse.json({ ok: true });
  }

  if (event !== "messages.upsert" && event !== "message" && event !== "message.any") {
    return NextResponse.json({ ok: true });
  }

  const msg = normalized;
  if (!msg) {
    return NextResponse.json({ ok: true });
  }

  const waPhone = msg.waPhone;
  if (!waPhone || waPhone.includes("@g.us")) {
    return NextResponse.json({ ok: true });
  }

  const bodyText = msg.body;
  const providerMsgId = msg.providerMsgId;

  let conversation = await prisma.waConversation.findFirst({
    where: { waPhone },
    orderBy: { createdAt: "desc" },
  });

  const open = conversation?.status === "OPEN" ? conversation : null;
  const identity = await officeChatIdentity(msg, open, phone =>
    phoneCandidates({ firstname: "", lastname: "", phone }),
  );
  if (!open) {
    conversation = await prisma.waConversation.create({
      data: { waPhone, ...identity, status: "OPEN" },
    });
  } else {
    conversation = open;
    if (identity.waName !== open.waName || identity.mauticContactId !== open.mauticContactId) {
      // A manual link made while looking up the number takes precedence.
      await prisma.waConversation.updateMany({
        where: { id: open.id, status: "OPEN", mauticContactId: open.mauticContactId, waName: open.waName },
        data: identity,
      });
      conversation = await prisma.waConversation.findUniqueOrThrow({ where: { id: open.id } });
    }
  }

  const existing = providerMsgId
    ? await prisma.waMessage.findUnique({ where: { evolutionMsgId: providerMsgId } })
    : null;

  if (!existing) {
    const direction = msg.fromMe ? "OUTBOUND" : "INBOUND";

    const storedMessage = await prisma.waMessage.create({
      data: {
        conversationId: conversation.id,
        direction,
        body: bodyText,
        deliveryStatus: msg.fromMe ? "SENT" : undefined,
        evolutionMsgId: providerMsgId,
      },
    });

    if (!msg.fromMe) {
      if (expectedSecret && process.env.WHATSAPP_PROVIDER === "waha" && providerMsgId) {
        try {
          const event = getWahaReplyEvent(body);
          if (event?.type === "inbound" && event.session === (process.env.WAHA_SESSION || "default") &&
            event.providerMessageId === providerMsgId && event.quotedMessageId) {
            const { linkQuote } = await import("@/lib/office/searchEvaluation");
            await linkQuote(storedMessage.id, event.quotedMessageId, conversation.id, event.occurredAt);
          }
        } catch {
          console.error("Citaat zoekadvies niet gemeten");
        }
      }
      try { await enqueuePreferenceMessage(storedMessage.id); }
      catch { console.error("WhatsApp preference queue unavailable; polling will recover"); }
    }

    await prisma.waConversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: new Date() },
    });

    // Een inkomende WhatsApp-reactie is een engagement-signaal → voed Mautic.
    if (!msg.fromMe && conversation.mauticContactId) {
      try {
        await addContactPoints(conversation.mauticContactId, 2);
      } catch (err) {
        console.error("Kon WhatsApp-punten niet naar Mautic schrijven:", err);
      }
    }
  }

  if (msg.fromMe && providerMsgId) {
    await applyReceipt(providerMsgId);
    await reconcilePbxOutgoing(waPhone, bodyText, providerMsgId, conversation.id);
  }
  if (isWhatsAppReplyEnabled("office") && expectedSecret && process.env.WHATSAPP_PROVIDER === "waha") {
    const replyEvent = getWahaReplyEvent(body);
    if (replyEvent?.session === (process.env.WAHA_SESSION || "default")) {
      try {
        await processWahaReplyEvent("office", replyEvent, conversation);
      } catch {
        console.error("Kantoor-WhatsApp-concept tijdelijk niet verwerkt");
        return NextResponse.json({ error: "Concept tijdelijk niet verwerkt" }, { status: 503 });
      }
    }
  }
  return NextResponse.json({ ok: true });
}
