import { normalizeReplyChatId } from "./whatsappReplyEvents";
import { normalizePbxPhone } from "./pbx/core";

type Candidate = { id: number; name: string };
type Current = { mauticContactId: number | null; waName: string | null };

export function customerName(value?: string | null) {
  const name = value?.trim().replace(/\s+/g, " ");
  if (!name || /^devreemakelaardij$/i.test(name.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, ""))) return null;
  return name.slice(0, 191);
}

// Provider names identify the sender. They are never authority to create a CRM card.
export async function officeChatIdentity(
  msg: { waPhone: string; waName?: string; fromMe: boolean },
  current: Current | null,
  lookup: (number: string) => Promise<Candidate[]>,
) {
  const saved = customerName(current?.waName);
  const incoming = msg.fromMe === false ? customerName(msg.waName) : null;
  const linked = current?.mauticContactId ?? null;
  if (saved && linked) return { waName: saved, mauticContactId: linked };

  const jid = normalizeReplyChatId(msg.waPhone);
  const number = jid && normalizePbxPhone("+" + jid.split("@")[0]);
  const cards = number ? await lookup(number).catch(() => {
    console.error("WhatsApp-contactcontrole mislukt. Nieuwe controle bij volgend bericht.");
    return [];
  }) : [];
  const card = linked ? cards.find(c => c.id === linked) : cards.length === 1 ? cards[0] : null;
  return {
    mauticContactId: linked ?? card?.id ?? null,
    waName: customerName(card?.name) || saved || incoming,
  };
}
