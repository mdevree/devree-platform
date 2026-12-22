import { mauticFetch } from "../mautic";
import { getContactNumber, normalizePhoneNumber } from "../phone";
import { normalizePbxPhone } from "./core";

export type Card = { id: number; name: string; realworks: boolean };
export type PhoneCards = { cards: Card[]; label: string; total: number };
type Hit = { id: number; isPublished: boolean; fields: { all: Record<string, unknown> } };

export function dutchNumber(value: unknown) {
  const number = normalizePbxPhone(value);
  return number && /^\+31[1-9]\d{8}$/.test(number) ? number : null;
}

type History = {
  direction: string; callerNumber: string; destinationNumber: string;
  mauticContactId: number | null; contactName: string | null; reason: string | null;
};

export function missingPeer(call: History, hasSpeech: boolean) {
  if (!hasSpeech || call.mauticContactId || (call.contactName && call.reason !== "pbx-201") ||
      !["inbound", "outbound"].includes(call.direction)) return null;
  return dutchNumber(getContactNumber(call.direction, call.callerNumber, call.destinationNumber));
}

const limit = 10;
export function parseCards(phone: string, data: {total: unknown; contacts: Record<string, Hit>}) {
  const total = Number(data.total);
  const hits = Object.entries(data.contacts);
  if (dutchNumber(phone) !== phone || !Number.isSafeInteger(total) || total < 1 ||
      hits.length !== Math.min(total, limit)) return null;
  const cards: Card[] = [];
  for (const [key, hit] of hits) {
    const id = Number(hit.id);
    const f = hit.fields?.all;
    if (!Number.isSafeInteger(id) || id < 1 || String(id) !== key || hit.isPublished !== true ||
        !f || ![f.phone, f.mobile].some(n => dutchNumber(n) === phone)) return null;
    const name = [f.firstname, f.lastname].filter(v => typeof v === "string")
      .join(" ").trim().replace(/\s+/g," ");
    cards.push({id, name, realworks: Boolean(String(f.realworks_code ?? "").trim())});
  }
  if (total > limit) return {total, cards: [], label: ""};
  cards.sort((a,b) => Number(b.realworks)-Number(a.realworks) || a.id-b.id);
  const names = new Map<string,string>();
  for (const {name} of cards) {
    if (name) names.set(name.toLocaleLowerCase("nl"), name);
  }
  const label = names.size <= 2 && cards.every(c => c.name) ? [...names.values()].join(" / ") : "";
  return {cards, total, label};
}

// Suggestions only. Do not select an identity for a workflow, a note or a project.
export async function readCards(phone: string) {
  if (!process.env.MAUTIC_CLIENT_ID || dutchNumber(phone) !== phone) return null;
  const {clean, plus31, withDash} = normalizePhoneNumber(phone);
  const variants = new Set([clean, plus31, withDash, "00"+phone.slice(1), phone.slice(1), withDash.replace("-", " ")]);
  const query = new URLSearchParams({"where[0][expr]":"orX", limit:String(limit)});
  let i = 0;
  for (const col of ["phone","mobile"]) for (const value of variants) {
    const key = "where[0][val][" + i++ + "]";
    query.set(key+"[col]",col);
    query.set(key+"[expr]","eq");
    query.set(key+"[val]",value);
  }
  const response = await mauticFetch("/api/contacts?"+query, {cache:"no-store",signal:AbortSignal.timeout(3000)});
  if (!response.ok) throw new Error("Contacten niet beschikbaar");
  return parseCards(phone, await response.json());
}

// One small process-local cache for the repeated 15/30s refreshes. No disk or browser storage.
const cache = new Map<string,{until:number; result:Promise<PhoneCards|null>}>();
export async function phoneHints(numbers: (string|null)[]) {
  const now = Date.now();
  for (const [key, item] of cache) if (item.until <= now) cache.delete(key);
  const results = new Map<string,PhoneCards>();
  const pending: Promise<void>[] = [];
  let budget = 3;
  for (const phone of new Set(numbers)) {
    if (!phone || dutchNumber(phone) !== phone) continue;
    let item = cache.get(phone);
    if (!item) {
      if (!budget || cache.size >= 128) continue;
      budget--;
      item = {until: now+180000, result: readCards(phone).catch(() => {
        const failed = cache.get(phone);
        if (failed) failed.until = Date.now()+30000;
        return null;
      })};
      cache.set(phone,item);
    }
    pending.push(item.result.then(value => {if (value) results.set(phone,value);}));
  }
  await Promise.all(pending);
  return results;
}

export function sameChoice(cards: PhoneCards | null, id: number, previous: Partial<Card> | null) {
  return cards?.cards.find(c => c.id===id && previous?.id===id && c.name===previous.name &&
    c.realworks===previous.realworks);
}
