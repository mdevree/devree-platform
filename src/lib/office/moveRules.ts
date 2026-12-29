import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { localDay, localInstant } from "./time";
export const digest = (obj: unknown) =>
  createHash("sha256").update(JSON.stringify(obj)).digest("hex");
export const emailDigest = (email: string) =>
  digest(email.trim().toLowerCase());
export const noticeId = () => randomBytes(24).toString("hex");
export function machine(scope: "inbox" | "editor", header: string | null) {
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!secret || !header || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  return timingSafeEqual(
    Buffer.from(header.slice(7), "hex"),
    createHmac("sha256", secret)
      .update("devree-move-v1/" + scope)
      .digest(),
  );
}
export function dueDate(slots: string[]) {
  if (
    !slots.length ||
    slots.length > 20 ||
    !slots.every((s) => typeof s === "string" && localInstant(s))
  )
    return null;
  const last = localInstant([...slots].sort().at(-1)!)!;
  let remaining = 2;
  for (let i = 1; i <= 12; i++) {
    const date = localDay(last, i);
    if (
      [0, 6].includes(new Date(date).getUTCDay()) ||
      /-(01-01|04-27|12-25|12-26)$/.test(date) ||
      ["2027-03-29", "2027-05-06", "2027-05-17"].includes(date)
    )
      continue;
    if (!--remaining) return localInstant(date + "T10:00");
  }
  return null;
}
export function command(text: string) {
  const t = text.trim().toLowerCase();
  return t === "akkoord"
    ? "send"
    : t === "overslaan"
      ? "skip"
      : t === "wachten"
        ? "wait"
        : "rewrite";
}
export function validText(t: unknown, max: number): t is string {
  return (
    typeof t === "string" &&
    !!t.trim() &&
    t.length <= max &&
    !/[<>{}\r\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(
      t,
    )
  );
}
export function approvedVersion(
  c: {
    version: number;
    state: string;
    until: Date | null;
    contextHash: string | null;
  },
  version: number,
  hash: string,
  now: Date,
) {
  return (
    c.version === version &&
    c.state === "controle" &&
    !!c.until &&
    c.until > now &&
    c.contextHash === hash
  );
}
export function validCopy(subject: unknown, body: unknown, allowed: string[]) {
  if (
    !validText(subject, 120) ||
    subject.includes("\n") ||
    !validText(body, 2200) ||
    /@|www\.|https?:|[a-z0-9]\.(nl|com|net|be|org|io)\b/i.test(subject)
  )
    return false;
  const urls = body.match(/https?:\/\/\S+/gi) ?? [];
  if (urls.length > 1 || urls.some((url) => !allowed.includes(url)))
    return false;
  return !/@|www\.|https?:|[a-z0-9]\.(nl|com|net|be|org|io)\b/i.test(
    urls.length ? body.replace(urls[0]!, "") : body,
  );
}
export const DAY = 86400000;
export function fingerprint(
  sourceKey: string,
  address: string,
  city: string,
  emailHash: string,
  moments: string[],
) {
  return digest([
    sourceKey,
    address.toLowerCase(),
    city.toLowerCase(),
    emailHash,
    [...new Set(moments)].sort(),
  ]);
}
export function noticeText(
  c: {
    viewingDraftId?: string | null;
    channelAdvice?: string | null;
    adviceReason?: string | null;
    reason: string;
    subject: string | null;
    body: string | null;
    version: number;
    id: string;
    until: Date | null;
  },
  target: string,
) {
  return [
    (c.viewingDraftId
      ? "Ter beoordeling · WhatsApp · versie "
      : "Ter beoordeling · Move · versie ") + c.version,
    c.viewingDraftId ? "EIGEN BEZICHTIGING · WHATSAPP" : "MOVE · E-MAIL",
    target,
    c.reason,
    c.channelAdvice ? "Advies " + c.channelAdvice + " · " + c.adviceReason : "",
    c.viewingDraftId
      ? "Controleer of dit WhatsApp-bericht nog passend is en of het nummer klopt."
      : "Een aanvraag bewijst geen bezoek. Controleer de aanleiding, de ontvanger en of deze service is afgesproken.",
    c.subject,
    c.body,
    "Geldig tot " +
      c.until?.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" }),
    "Antwoord met uitsluitend ‘akkoord’ om " +
      (c.viewingDraftId ? "dit WhatsApp-bericht" : "deze mail via Mautic") +
      " te versturen. Met ‘wachten’ stel je twee dagen uit. ‘Overslaan’ sluit deze ronde. Laat je handtekening weg. Andere tekst is feedback voor een nieuw concept. Controleer de verwerking in Kantoor. Bij een niet-herkende of verlopen reactie gebeurt er niets.",
    "https://kantoor.devreemakelaardij.nl/opvolging/move#" + c.id,
  ].join("\n\n");
}
