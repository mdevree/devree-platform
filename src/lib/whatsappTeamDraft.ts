import { toWhatsAppJid } from "./phone";

export const TEAM_PURPOSE = "kantoorconcept";

export function teamPhone(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 50 || !/^\+?[\d ().-]+$/.test(raw.trim())) return null;
  const input = raw.replace(/[\s.-]/g, "").replace(/^(\+31|0031|31)\(0\)/, "$1").replace(/[()]/g, "");
  if (!/^(?:0[1-9]\d{8}|6\d{8}|(?:\+|00)?[1-9]\d{9,14})$/.test(input)) return null;
  const digits = toWhatsAppJid(input)?.split("@")[0];
  if (!digits || (digits.startsWith("31") && !/^31[1-9]\d{8}$/.test(digits))) return null;
  return "+" + digits;
}

export function teamDraftInput(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const { phone, name, body, contactId, conversationId, account } = data as Record<string, unknown>;
  const recipientPhone = teamPhone(phone);
  if (!recipientPhone || (account !== undefined && account !== "office") ||
      typeof body !== "string" || !body.trim() || body.length > 10000 ||
      (name !== undefined && (typeof name !== "string" || name.length > 191)) ||
      (contactId !== undefined && (typeof contactId !== "number" || !Number.isSafeInteger(contactId) || contactId < 1 || contactId > 2147483647)) ||
      (conversationId !== undefined && (typeof conversationId !== "string" || !/^[\w-]{1,191}$/.test(conversationId))) ||
      (contactId && conversationId)) return null;

  return { recipientPhone, recipientName: name?.trim() || null, body: body.trim(), contactId, conversationId };
}
