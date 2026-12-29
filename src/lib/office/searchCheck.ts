import type { OfficeReview } from "@prisma/client";
import { digest, emailDigest, DAY, validText } from "./moveRules";
import { Stale } from "./work";

export type CheckCard = Pick<
  OfficeReview,
  "contactId" | "sourceKey" | "title" | "body" | "createdAt" | "evidence"
>;
export const checkPrefix = "zoekcheck/";
export const followPrefix = "zoekvervolg/";
export const visibleSteps = ["kanaalcheck", "eindcontrole", "dossiercheck"];
export const followSteps = [...visibleSteps, "reactietermijn", "na_poging"];
export function checkKey(
  id: number,
  sid: string,
  relation: string,
  email: string,
) {
  return (
    checkPrefix + id + "/" + sid + "/" + digest([relation, emailDigest(email)])
  );
}
export function formalGreeting(name: string) {
  if (!/^(?:mevrouw|meneer) [\p{L}][\p{L} .’'-]{0,68}$/u.test(name))
    throw new Stale();
  return (
    "Geachte " +
    (name.startsWith("meneer ") ? "heer " + name.slice(7) : name) +
    ","
  );
}
export function checkDraft(name: string, text: string) {
  if (
    !validText(text, 1500) ||
    /\b(je|jij|jou|jouw|jullie|hoi|hey|hi)\b/i.test(text)
  )
    throw new Stale();
  return (
    formalGreeting(name) +
    "\n\n" +
    text.trim() +
    "\n\nMet vriendelijke groet,\nMelvin de Vree"
  );
}
export function dateStep(state: string, at: Date, now: Date) {
  const age = +now - +at;
  return (
    (state === "reactietermijn" && age >= 14 * DAY) ||
    (state === "na_poging" && age >= 30 * DAY)
  );
}
export function logStep(
  row: Pick<OfficeReview, "state" | "version">,
  d: Record<string, unknown>,
) {
  if (
    !visibleSteps.includes(row.state) ||
    d.version !== row.version ||
    d.checked !== true
  )
    throw new Stale();
  if (d.cmd === "stopronde") return "afgehandeld";
  if (row.state === "eindcontrole" && d.cmd === "gestopt_in_realworks")
    return "extern_gestopt";
  if (
    row.state === "kanaalcheck" &&
    ["gebeld_geen_gehoor", "whatsapp_handmatig"].includes(String(d.cmd))
  )
    return "na_poging";
  throw new Stale();
}

export type Attempt = { at: number; channel: string };
export function hasContact(
  start: Date,
  other: number,
  events: { at: number; channel: string }[],
  attempt?: Attempt,
) {
  if (!Number.isFinite(other) || !Number.isFinite(+start) || other >= +start)
    return true;
  const found = events.filter((e) => e.at >= +start);
  if (!found.length) return false;
  // Accept at most the single outgoing attempt logged by the reviewer, never a reply.
  return (
    !attempt ||
    found.length !== 1 ||
    found[0].channel !== attempt.channel ||
    found[0].at > attempt.at ||
    attempt.at - found[0].at > 30 * 60 * 1000
  );
}
