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
// Only the new format, never the older note appended during migration.
export function splitConcept(note: string) {
  const header = "Codex · rechtstreeks beluisterd\n";
  if (!note.startsWith(header) || note.includes("—— Eerdere notitie ——"))
    return null;
  const parts = note.slice(header.length).split("\n\n");
  const core = parts.shift()?.trim();
  if (!core || core.includes("\n")) return null;
  const next = parts[0]?.startsWith("Vervolg — ")
    ? parts.shift()?.slice("Vervolg — ".length).trim()
    : "";
  const check = parts[0]?.startsWith("Te controleren — ")
    ? parts.shift()?.slice("Te controleren — ".length).trim()
    : "";
  return parts.length || next?.includes("\n") || check?.includes("\n")
    ? null
    : { core, next, check };
}
