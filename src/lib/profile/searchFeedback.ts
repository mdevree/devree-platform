import { isDeepStrictEqual } from "node:util";
import { DAY } from "../office/moveRules";
import { localDay } from "../office/time";
import type { serviceMail } from "./serviceHistory";

type Mail = ReturnType<typeof serviceMail>[number];
type Sent = { updatedAt: Date; title: string; body: string };
type Message = { createdAt: Date; direction: string; body: string };
type Data = Record<string, unknown>;

// The two Mautic fields can mirror one preference set. Never union conflicting snapshots.
export function profileWishes(search: Data, ai: Data) {
  const a = search.activePersonalPreferences,
    b = ai.actuele_woonvoorkeuren;
  if (a != null && b != null && !isDeepStrictEqual(a, b))
    return { conflict: true };
  return { conflict: false, values: a ?? b };
}

const normalize = (text: string) =>
  text.toLowerCase().replace(/\s+/g, " ").trim();
const endedPattern =
  /\b(?:niet meer (?:op zoek|zoekend)|zoek(?:en)? niet meer|zoek(?:en)? (?:is )?gestopt|zoekopdracht (?:stoppen|gestopt|beëindigd)|(?:woning|huis|appartement|iets) (?:al )?(?:gekocht|gevonden)|(?:al |inmiddels )geslaagd|afmelden|uitschrijven|unsubscribe|no longer looking|bought a (?:home|house))\b/i;
const ended = (s: string) =>
  endedPattern.test(
    normalize(s).replace(
      /\bgeen (?:geschikte |passende )?(?:woning|huis|appartement) (?:gevonden|gekocht)\b/g,
      "",
    ),
  );
const still =
  /^(?:helaas )?(?:(?:ik heb|wij hebben|we hebben|hebben we|heb ik) )?(?:(?:tot nu toe|helaas) )?nog (?:niks|niets|geen (?:geschikte |passende )?(?:woning|huis|appartement))(?: (?:passends|geschikts))? gevonden(?: helaas)?[.!…]*$/i;
const explicit =
  /^(?:ik ben nog (?:steeds )?op zoek|(?:wij|we) zijn nog (?:steeds )?op zoek|(?:wij|we) zoeken nog|ik zoek nog)(?: (?:naar )?(?:een )?(?:huis|woning|appartement))?[.!…]*$/i;

export function searchReplySignal(text: string) {
  const t = normalize(text);
  if (still.test(t) || explicit.test(t)) return "Zoekt nog";
  if (
    /^(?:ik wil (?:me |mij )?(?:graag )?(?:afmelden|uitschrijven)|(?:graag )?(?:afmelden|uitschrijven)|unsubscribe)[.! ]*$/.test(
      t,
    )
  )
    return "Afmelding gevraagd";
  if (
    /^(?:ik heb|we hebben|wij hebben) (?:inmiddels |al )?(?:een )?(?:woning|huis|appartement|iets) gekocht[.! ]*$/.test(
      t,
    )
  )
    return "Aankoop gemeld";
  if (
    /^(?:ik heb|we hebben|wij hebben) (?:inmiddels |al )?(?:een )?(?:woning|huis|appartement|iets) gevonden[.! ]*$/.test(
      t,
    )
  )
    return "Woning gevonden";
  if (
    /\b(?:bezwaar|ongewenste mail|geen contact meer|niet meer (?:benaderen|mailen))\b/.test(
      t,
    )
  )
    return "Mogelijk bezwaar";
  if (ended(t)) return "Mogelijk gestopt";
  return "Overige reactie";
}

function motive(value: unknown) {
  if (typeof value !== "string") return;
  const t = normalize(value);
  if (ended(t)) return "stop";
  if (
    /\b(?:nog (?:niks|niets|geen (?:passende |geschikte )?(?:woning|huis|appartement))(?: passends)? gevonden|nog (?:steeds )?op zoek)\b/.test(
      t,
    )
  )
    return "zoekt";
}
function profileState(ai: Data, field?: string | null) {
  const situation = ai.situatie as Data | undefined;
  const signals = [motive(situation?.motivatie_aankoop), motive(field)];
  return signals.includes("stop")
    ? "stop"
    : signals.includes("zoekt")
      ? "zoekt"
      : undefined;
}

// Mautic notes have no In-Reply-To header. Only attribute an answer to a
// specific send when the quoted, approved question uniquely identifies it.
export function matchReply<T extends Sent>(m: Mail, raw: string, history: T[]) {
  if (!/^(?:re|aw|antw):/i.test(m.subject)) return;
  const quote = normalize(
    raw
      .split(/\n(?:Op [^\n]+schreef|On [^\n]+ wrote|\s*>)/i)
      .slice(1)
      .join(" ")
      .replace(/\n\s*>+\s*/g, " ")
      .replace(/[*_>]/g, " "),
  );
  const matches = history.filter((s) => {
    if (
      !s.title.endsWith(" · E-mail") ||
      s.updatedAt >= m.at ||
      +m.at - +s.updatedAt > 30 * DAY
    )
      return false;
    const paragraphs = s.body.trim().split(/\n{2,}/);
    const question = normalize(paragraphs.slice(1, -1).join(" "));
    return question.length >= 35 && quote.includes(question);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function searchFeedback(input: {
  now: Date;
  profile: Data;
  motivation?: string | null;
  mail: Mail[];
  notes: { id: number; text: string }[];
  messages: Message[];
  calls: { timestamp: Date }[];
  history: Sent[];
  searchStart?: Date;
}) {
  const { now, profile, motivation, mail, notes, messages, calls, history } =
    input;
  const state = profileState(profile, motivation);
  const recent = (d: Date) => +d >= +now - 90 * DAY && d <= now;
  const within = (d: Date) =>
    d <= now && (input.searchStart ? d >= input.searchStart : recent(d));
  const received = mail.filter(
    (m) => m.direction === "ontvangen" && within(m.at),
  );
  const wa = messages.filter(
    (m) => m.direction === "INBOUND" && within(m.createdAt),
  );
  const events = [
    ...received.map((m) => ({ at: m.at, text: m.text, mail: m })),
    ...wa.map((w) => ({ at: w.createdAt, text: w.body, mail: undefined })),
  ].sort((a, b) => +b.at - +a.at);
  const last = events[0];
  const scoped = history.filter((h) => within(h.updatedAt));
  const answered = received
    .map((m) => ({
      m,
      s: matchReply(m, notes.find((n) => n.id === m.id)?.text || "", scoped),
    }))
    .filter((a) => a.s);
  // Group follow-ups on the same quoted question and measure its first reply once.
  const match = answered.filter((a) => a.s === answered[0]?.s).at(-1);
  const advice = match?.s;
  // dateTime is truncated to the minute. Report an upper bound, not false precision.
  const reply = advice
    ? {
        aanleiding: advice.title.split(" · ")[0],
        verzonden: advice.updatedAt,
        ontvangen: match.m.at,
        kanaal: "E-mail",
        binnenMinuten: Math.ceil((+match.m.at - +advice.updatedAt) / 60000) + 1,
      }
    : undefined;
  const text = last && normalize(last.text);
  const discussed = events.find((e) => {
    const t = normalize(e.text);
    if (!explicit.test(t) && !still.test(t)) return false;
    return (
      /\b(woning|huis|appartement)\b/.test(t) ||
      (!!e.mail &&
        (answered.some((a) => a.m.id === e.mail?.id) ||
          (state === "zoekt" &&
            /\b(zoektocht|woning|zoekopdracht)\b/i.test(e.mail.subject))))
    );
  });
  const direct = !!discussed && discussed === last && recent(last.at);
  // A new sync, incoming "thanks" or a mail opening cannot resume a search.
  const resumed = events.find((e) =>
    /^(?:ik ben|wij zijn|we zijn) (?:weer|opnieuw) op zoek naar een (?:woning|huis|appartement)[.!]*$/i.test(
      normalize(e.text),
    ),
  );
  // An unverified or stale search sync must not make an older direct
  // purchase statement disappear after 90 days. Only a clear restart counts.
  const unresolvedPurchase = (text: string, at: Date) =>
    at <= now &&
    (!input.searchStart || at >= input.searchStart) &&
    (!resumed || at >= resumed.at) &&
    ["Aankoop gemeld", "Woning gevonden"].includes(searchReplySignal(text));
  const stop =
    state === "stop" ||
    mail.some(
      (m) => m.direction === "ontvangen" && unresolvedPurchase(m.text, m.at),
    ) ||
    messages.some(
      (m) =>
        m.direction === "INBOUND" && unresolvedPurchase(m.body, m.createdAt),
    ) ||
    mail.some(
      (m) =>
        m.direction === "ontvangen" &&
        m.at <= now &&
        /^(?:graag )?(?:afmelden|uitschrijven|unsubscribe)[.!]*$/i.test(
          normalize(m.text),
        ),
    ) ||
    messages.some(
      (m) =>
        m.direction === "INBOUND" &&
        m.createdAt <= now &&
        /^(?:graag )?(?:afmelden|uitschrijven|unsubscribe)[.!]*$/i.test(
          normalize(m.body),
        ),
    ) ||
    events.some(
      (e) =>
        ended(e.text) &&
        (!resumed ||
          e.at >= resumed.at ||
          /\b(?:afmelden|uitschrijven|unsubscribe)\b/i.test(e.text)),
    );
  // A later conversation or a simultaneous different reply invalidates personalization.
  const reliable =
    direct &&
    !stop &&
    !events
      .slice(1)
      .some((e) => +e.at === +last.at && normalize(e.text) !== text) &&
    !calls.some((c) => c.timestamp >= last.at) &&
    !mail.some((m) => m.direction === "onbekend" && m.at >= last.at);
  return {
    controle: stop ? "Controleer of de zoektocht is beëindigd." : undefined,
    profiel:
      state === "zoekt" && !stop && !reliable
        ? "Nog zoekend volgens Mautic. Controleer de actualiteit."
        : undefined,
    reactie: reply,
    bevestigd: reliable
      ? {
          datum: last.at,
          kanaal: last.mail ? "E-mail" : "WhatsApp",
          uitkomst: "Nog zoekend",
          profielBevestigt: state === "zoekt",
        }
      : undefined,
    besproken:
      discussed?.at && (!answered.length || discussed.at > answered[0].m.at)
        ? discussed.at
        : answered[0]?.m.at,
  };
}
export type SearchFeedback = ReturnType<typeof searchFeedback>;

export function feedbackReason(info: SearchFeedback) {
  const f = info.bevestigd;
  if (f)
    return (
      localDay(f.datum) +
      " · " +
      f.kanaal +
      " · nog zoekend." +
      (f.profielBevestigt ? " Ook in Mautic." : "")
    );
  if (info.reactie)
    return (
      localDay(info.reactie.ontvangen) +
      " · reactie op eerder zoekadvies. Controleer de inhoud."
    );
  return info.profiel || "";
}
