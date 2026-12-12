import { localDay, localInstant } from "./time";
export type Step = {
  kind: "promise" | "wait" | "pause" | "check";
  title: string;
  due: string;
};
export const labels = {
  promise: "Wij zijn aan zet",
  wait: "Klant aan zet",
  pause: "Geen opvolging",
  check: "Eerst controleren",
};
// Only a controlled vocabulary is eligible for the seller's summary. Never quote a private viewing note.
export const topics = {
  tuin_plus: "De tuin viel in de smaak",
  tuin_min: "Twijfel over de tuin",
  ruimte_plus: "Positief over de ruimte",
  ruimte_min: "Twijfel over de ruimte",
  ligging_plus: "Positief over de ligging",
  ligging_min: "Twijfel over de ligging",
  onderhoud: "Vragen over onderhoud",
  afwerking: "Positief over de afwerking",
  vervolg: "Interesse in een tweede bezichtiging",
  afgezien: "Ziet af van verder contact over deze woning",
};
export type Topic = keyof typeof topics;
export function validFeedback(v: unknown): v is Topic[] {
  return (
    Array.isArray(v) &&
    v.length <= Object.keys(topics).length &&
    new Set(v).size === v.length &&
    v.every((k) => typeof k === "string" && Object.hasOwn(topics, k))
  );
}
export function validSteps(v: unknown): v is Step[] {
  return (
    Array.isArray(v) &&
    v.length <= 12 &&
    v.every(
      (x) =>
        x &&
        typeof x.kind === "string" &&
        Object.hasOwn(labels, x.kind) &&
        typeof x.title === "string" &&
        !!x.title.trim() &&
        x.title.length <= 180 &&
        typeof x.due === "string" &&
        (!x.due ||
          (["promise", "check"].includes(x.kind) && !!localInstant(x.due))) &&
        Object.keys(x).every((k) => ["kind", "title", "due"].includes(k)),
    )
  );
}
function deadline(s: string, base: Date) {
  const day = /\b(overmorgen|morgen|vandaag)\b/i.exec(s)?.[1].toLowerCase();
  const time =
    /\b(?:om|v[oó][oó]r|uiterlijk)\s+([01]?\d|2[0-3]|twaalf)(?:[.:]([0-5]\d))?(?:\s*uur)?\b/i.exec(
      s,
    );
  if (!day || !time) return "";
  const hour =
    time[1].toLowerCase() === "twaalf" ? "12" : time[1].padStart(2, "0");
  const value =
    localDay(base, day === "vandaag" ? 0 : day === "morgen" ? 1 : 2) +
    "T" +
    hour +
    ":" +
    (time[2] || "00");
  return localInstant(value) ? value : "";
}
export function suggest(note: string, follow: string, base: Date) {
  const steps: Step[] = [],
    feedback = new Set<Topic>();
  for (const [text, explicit] of [
    [note, false],
    [follow, true],
  ] as const) {
    for (const sentence of text.split(
      /(?:[.!?](?!\d)|\n|;|\s+(?:en|maar)\s+(?=(?:ik|wij|we|klant|kijker|ze|zij)\b))/i,
    )) {
      const s = sentence.trim().replace(/\s+/g, " ");
      if (!s) continue;
      const pause =
        /\b(?:geen (?:verder )?contact|niet (?:meer )?(?:bellen|appen|benaderen|mailen)|laat .* met rust|zelf geen contact|geen interesse|niet geïnteresseerd|ziet af)\b/i.test(
          s,
        );
      const waiting =
        /\b(?:belt|bellen|mailt|mailen|appt|appen|reageert|neemt|nemen)\b.{0,30}\bzelf\b|\b(?:klant|kijker|hij|zij|ze)\b.{0,35}\b(?:laat|laten|komt|komen)\b.*\b(?:weten|terug)\b|\bwacht(?:en)? op (?:de )?(?:klant|kijker)\b/i.test(
          s,
        ) && !/\b(?:ik|we|wij)\b/i.test(s);
      const promised =
        /\b(?:beloofd|toegezegd|ik zal|wij zullen|ik stuur|wij sturen|we sturen|ik mail|ik bel|we bellen|ik vraag|ik regel|ik kom|ik zoek|wij mailen|we mailen|terugbellen|nasturen|nog (?:opvragen|mailen|sturen))\b/i.test(
          s,
        );
      const unsure =
        /\b(?:mogelijk|misschien|eventueel|niet|geen|al (?:gedaan|gemaild|verstuurd|gebeld)|zou)\b/i.test(
          s,
        );
      if (!unsure) {
        if (/twijfel.*tuin|tuin.*(?:klein|twijfel)/i.test(s))
          feedback.add("tuin_min");
        else if (
          /tuin.*(?:mooi|prettig|fijn|positief)|(?:mooie|fijne|prachtige) tuin/i.test(
            s,
          )
        )
          feedback.add("tuin_plus");
        if (/(?:slaapkamer|woonkamer|ruimte).*(?:klein|krap)/i.test(s))
          feedback.add("ruimte_min");
        if (/(?:fijne|mooie|goede) ligging/i.test(s))
          feedback.add("ligging_plus");
        if (/(?:vraag|twijfel).*onderhoud/i.test(s)) feedback.add("onderhoud");
        if (/(?:wil|graag|interesse).*(?:tweede|2e) bezichtiging/i.test(s))
          feedback.add("vervolg");
      }
      if (
        pause ||
        waiting ||
        promised ||
        explicit ||
        /\b(?:vraagt|gevraagd|graag ontvangen|wil weten)\b/i.test(s)
      ) {
        const kind = pause
          ? "pause"
          : unsure
            ? "check"
            : waiting
              ? "wait"
              : promised
                ? "promise"
                : "check";
        const title = s.slice(0, 180);
        if (!steps.some((x) => x.title.toLowerCase() === title.toLowerCase()))
          steps.push({
            kind,
            title,
            due: kind === "promise" ? deadline(s, base) : "",
          });
      }
    }
  }
  return { steps, feedback: [...feedback] };
}
export function draftFor(step: Step) {
  if (step.kind !== "promise") return "";
  if (
    /\b(?:mail|mailen|sturen|stuur|nasturen|toesturen|stuurde)\b/i.test(
      step.title,
    )
  ) {
    const subject = /aanbouw/i.test(step.title)
      ? "de stukken over de aanbouw"
      : /vve/i.test(step.title)
        ? "de gevraagde VvE-stukken"
        : /plattegrond/i.test(step.title)
          ? "de plattegrond"
          : "de gevraagde informatie";
    return (
      "Goedendag,\n\nZoals afgesproken stuur ik u " +
      subject +
      ". Laat het gerust weten als u nog vragen heeft.\n\nMet vriendelijke groet,\nDe Vree Makelaardij"
    );
  }
  return "";
}
