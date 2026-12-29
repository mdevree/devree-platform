export type Params = Record<string, string | string[] | undefined>;
export const tabs = [
  ["werk", "Te beoordelen"],
  ["kansen", "Kansen"],
  ["wacht", "In afwachting"],
  ["archief", "Afgehandeld"],
] as const;
export type Tab = (typeof tabs)[number][0];
export const archivedMove = ["gesloten", "verzonden"];
export const waitingMove = ["wachten", "schrijven"];
export function moveTab(state: string): Tab | null {
  if (state === "gekoppeld") return null;
  if (archivedMove.includes(state)) return "archief";
  if (waitingMove.includes(state)) return "wacht";
  return "werk";
}
export function hubTab(params: Params): Tab {
  if (
    params.id ||
    params.project ||
    params.taak ||
    params.afspraak ||
    params.move
  )
    return "werk";
  if (params.kans) return "kansen";
  return tabs.find(([key]) => key === params.lijst)?.[0] ?? "werk";
}
export function legacyKansen(params: Params, bron?: string) {
  const q = new URLSearchParams({ lijst: "kansen" });
  for (const [k, v] of Object.entries(params)) {
    if (
      ["lijst", "bron", "id", "project", "taak", "afspraak", "move"].includes(k)
    )
      continue;
    for (const entry of Array.isArray(v) ? v : [v])
      if (entry) q.append(k, entry);
  }
  if (bron) q.set("bron", bron);
  return "/opvolging?" + q;
}
export function legacyMove(hash: string) {
  const key = hash.slice(1);
  if (!key || key === "zoekadvies") return "/opvolging#zoekadvies";
  return /^[a-zA-Z0-9_-]{1,191}$/.test(key)
    ? "/opvolging?move=" + encodeURIComponent(key) + "#" + key
    : "/opvolging";
}
