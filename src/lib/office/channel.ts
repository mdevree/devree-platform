import type { MoveCase } from "@prisma/client";
import { localStamp } from "./time";

export const channels = ["E-mail", "WhatsApp", "Bellen"] as const;
export type Channel = (typeof channels)[number];
export const periods = ["Ochtend", "Middag", "Avond"];
export const outcomes = [
  "Geen reactie",
  "In gesprek",
  "Afspraak",
  "Geholpen",
  "Geen behoefte",
  "Afmelding",
];
export type Preference = Pick<
  MoveCase,
  "preferredChannel" | "preferredWindow" | "preferenceAt"
>;
type Input = {
  calls: { timestamp: Date; direction: string; reason: string | null }[];
  messages: { direction: string; createdAt: Date; body: string }[];
  notes: { dateTime: string; text: string }[];
  confirmed: string[];
  incomingMail?: string;
  earlier?: { channel: Channel; at: Date }[];
};

function request(text: string): Channel | null {
  if (/\b(?:niet|geen|nooit|stop)\b/i.test(text)) return null;
  const matches: Channel[] = [];
  if (
    /\b(bel mij|bel me|graag (?:even )?terugbellen|liever bellen|bij voorkeur telefonisch|terugbellen afgesproken)\b/i.test(
      text,
    )
  )
    matches.push("Bellen");
  if (
    /\b(liever (?:via )?(?:de )?(?:mail|e-mail)|graag (?:per|via) (?:mail|e-mail)|mail me)\b/i.test(
      text,
    )
  )
    matches.push("E-mail");
  if (
    /\b(liever (?:een )?appje|graag (?:een )?appje|(?:liever|graag) (?:per|via) whatsapp|app me)\b/i.test(
      text,
    )
  )
    matches.push("WhatsApp");
  return matches.length === 1 ? matches[0] : null;
}
export function advise(
  input: Input,
  baseline: Channel,
  pref?: Preference | null,
) {
  const days = new Map<Channel, Map<string, string>>();
  const add = (channel: Channel, date: Date) => {
    if (!Number.isFinite(+date)) return;
    const daily = days.get(channel) || new Map<string, string>();
    const stamp = localStamp(date),
      day = stamp.slice(0, 10),
      hour = Number(stamp.slice(11, 13));
    if (!daily.has(day))
      daily.set(day, hour < 12 ? "Ochtend" : hour < 18 ? "Middag" : "Avond");
    days.set(channel, daily);
  };
  const hints = new Set<Channel>();
  const signal = (t: string) => {
    const channel = request(t);
    if (channel) hints.add(channel);
  };
  input.messages
    .filter((m) => m.direction === "INBOUND")
    .forEach((m, i) => {
      if (m.body.trim().length < 5) return;
      add("WhatsApp", m.createdAt);
      if (i === 0) signal(m.body);
    });
  for (const n of input.notes) {
    const text = n.text.replace(/<[^>]*>/g, " ").trim();
    if (
      /^(?:📧|✉️?|📩|📨)?\s*e-?mail\s+(?:ontvangen|van)\b/i.test(text) &&
      !/automatisch antwoord|out of office|afwezigheidsmelding/i.test(text)
    )
      add("E-mail", new Date(n.dateTime));
  }
  for (const a of input.calls)
    if (
      a.direction === "inbound" &&
      ["answered", "completed"].includes(a.reason || "")
    )
      add("Bellen", a.timestamp);
  if (input.incomingMail) signal(input.incomingMail);
  for (const t of input.confirmed) signal(t);
  // Recent contact is primary. Four older days count as one supporting day,
  // up to two, and cannot select a channel without recent contact.
  const old = new Map<Channel, Set<string>>();
  for (const { channel, at } of input.earlier ?? []) {
    if (!Number.isFinite(+at)) continue;
    const day = localStamp(at).slice(0, 10);
    if (days.get(channel)?.has(day)) continue;
    const seen = old.get(channel) ?? new Set<string>();
    seen.add(day);
    old.set(channel, seen);
  }
  const ranked = channels
    .map((channel) => {
      const n = days.get(channel)?.size || 0,
        past = old.get(channel)?.size || 0;
      return { channel, n, past, weight: n + (n ? Math.min(2, past / 4) : 0) };
    })
    .sort((a, b) => b.weight - a.weight || b.n - a.n);
  let channel = baseline,
    reason =
      "Te weinig duidelijke signalen. Controleer het gebruikelijke kanaal bij deze aanleiding.";
  if (
    pref?.preferredChannel &&
    channels.some((ch) => ch === pref.preferredChannel)
  ) {
    channel = pref.preferredChannel as Channel;
    reason = "Door kantoor bevestigde klantvoorkeur.";
  } else if (hints.size === 1) {
    channel = [...hints][0];
    reason =
      "Mogelijk uitdrukkelijk verzoek in het laatste bericht of een bevestigde notitie. Controleer de afspraak.";
  } else if (
    !hints.size &&
    ranked[0].n >= 2 &&
    ranked[0].weight >= 3 &&
    ranked[0].weight >= 2 * ranked[1].weight + 1
  ) {
    channel = ranked[0].channel;
    reason =
      "Op " +
      ranked[0].n +
      " recente contactdagen" +
      (ranked[0].past ? " en " + ranked[0].past + " oudere contactdagen" : "") +
      " via dit kanaal. Dit is een aanwijzing.";
  }
  const values = Array.from(days.get(channel)?.values() || []);
  const part = periods.find(
    (p) =>
      values.length >= 4 &&
      values.filter((x) => x === p).length >= values.length * 0.75,
  );
  const conflict = hints.size > 1 || (hints.size === 1 && !hints.has(channel));
  const time = pref?.preferredWindow
    ? " Afgesproken dagdeel is de " + pref.preferredWindow.toLowerCase() + "."
    : part
      ? " Vaak contact in de " + part.toLowerCase() + "."
      : "";
  return {
    channelAdvice: conflict ? "Eerst controleren" : channel,
    adviceReason:
      (conflict
        ? "Tegenstrijdige voorkeuren. Controleer het laatste contact."
        : reason) + time,
  };
}
export function windowFits(c: Preference, now: Date) {
  if (!c.preferredWindow) return true;
  const h = Number(localStamp(now).slice(11, 13));
  return (
    h >= 8 &&
    h < 21 &&
    c.preferredWindow === (h < 12 ? "Ochtend" : h < 18 ? "Middag" : "Avond")
  );
}
