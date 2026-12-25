export const choices = {
  ok: "Klopt",
  missing: "Iets gemist",
  speaker: "Verkeerde spreker",
  wrong: "Feit of afspraak onjuist",
  identity: "Verkeerde koppeling",
  unclear: "Niet te beoordelen",
};
export type Rating = keyof typeof choices;
export function isRating(x: unknown): x is Rating {
  return typeof x === "string" && Object.hasOwn(choices, x);
}

export const topics = [
  "Bieding",
  "Bezichtiging",
  "Taxatie",
  "Waardebepaling",
  "Verkoopgesprek",
  "Woonwensen",
  "Oplevering",
  "Overdracht",
  "Koopovereenkomst",
  "Notaris",
  "Meerdere dossiers",
  "Overig",
];
const header = "Codex · rechtstreeks beluisterd\n";
const marker = "\n\n—— Eerdere notitie ——\n";
// The signed text stays intact. Only the first block may supply current information.
export function conceptView(note: string) {
  if (!note.startsWith(header)) return null;
  const [current, history, ...more] = note.split(marker);
  if (
    more.length ||
    (history !== undefined && !history.trim()) ||
    /Eerdere notitie|[\r]/i.test(current)
  )
    return null;
  const parts = current.slice(header.length).split("\n\n");
  const tagged = parts[0]?.startsWith("Onderwerp — ");
  const topic = tagged ? parts.shift()!.slice("Onderwerp — ".length) : "";
  if (tagged && !topics.includes(topic)) return null;
  const core = parts.shift()?.trim();
  if (
    !core ||
    core.includes("\n") ||
    /^(Onderwerp|Woonwens|Vervolg|Te controleren) —/.test(core)
  )
    return null;
  const read = (label: string) =>
    parts[0]?.startsWith(label)
      ? parts.shift()!.slice(label.length).trim()
      : "";
  const wish = tagged ? read("Woonwens — ") : "";
  if (wish.includes("\n") || (wish && topic === "Meerdere dossiers"))
    return null;
  const next = read("Vervolg — ");
  const check = read("Te controleren — ");
  if (parts.length || next.includes("\n") || check.includes("\n")) return null;
  return { current, history, topic, wish, parts: { core, next, check } };
}
export function splitConcept(note: string) {
  return conceptView(note)?.parts ?? null;
}
