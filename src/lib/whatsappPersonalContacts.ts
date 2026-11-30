import { createHash } from "node:crypto";
import { prisma } from "./prisma";
import { getContactFull } from "./mautic";
import { toWhatsAppJid } from "./phone";
import { normalizeReplyChatId } from "./whatsappReplyEvents";

export const inclusionTag = "privé-whatsapp-concepten";
export const personalChatHash = (chat: string) => createHash("sha256").update(chat).digest("hex");

export async function matchPersonalWhatsAppContact(chatId: string, at?: Date) {
  const owner = process.env.WHATSAPP_REPLY_OWNER_USER_ID;
  if (!owner) return null;
  const selected = await prisma.waPersonalContact.findUnique({ where: { ownerUserId_chatHash: { ownerUserId: owner, chatHash: personalChatHash(chatId) } } });
  if (!selected?.enabled || (at && at.getTime() < selected.since.getTime())) return null;
  const contact = await getContactFull(selected.contactId, AbortSignal.timeout(5000));
  if (!contact) throw Error("Persoonlijke contactcontrole niet beschikbaar");
  const exclusion = (process.env.WHATSAPP_REPLY_PERSONAL_EXCLUSION_TAG || "whatsapp-persoonlijk-uitsluiten").toLowerCase();
  const tags = contact.tags.map(t => t.toLowerCase());
  if (contact.id !== selected.contactId || !tags.includes(inclusionTag) || tags.includes(exclusion)) return null;
  const jid = toWhatsAppJid(contact.mobile || contact.phone || "");
  if (!jid || normalizeReplyChatId(jid) !== chatId) return null;
  return { id: contact.id, name: [contact.firstname, contact.lastname].filter(Boolean).join(" ") };
}
