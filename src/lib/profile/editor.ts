function original(text: string | null) {
  const obj = JSON.parse(text || "{}");
  if (!obj || typeof obj !== "object" || Array.isArray(obj))
    throw Error("Ongeldig profiel");
  return obj;
}
export function newField(text: string | null, key: string) {
  try {
    return !Object.hasOwn(original(text), key);
  } catch {
    return false;
  }
}
export function keepsShape(before: unknown, after: unknown): boolean {
  if (before == null) return true;
  if (typeof before !== "object") return typeof after === typeof before;
  if (
    !after ||
    typeof after !== "object" ||
    Array.isArray(before) !== Array.isArray(after)
  )
    return false;
  return Object.entries(before).every(
    ([k, v]) =>
      Object.hasOwn(after, k) &&
      keepsShape(v, (after as Record<string, unknown>)[k]),
  );
}
export function editorValue(
  base: string | null,
  edited: Record<string, unknown>,
  raw: Record<string, string>,
) {
  const prev = original(base);
  const result = { ...edited };
  for (const [key, text] of Object.entries(raw)) {
    if (!Object.hasOwn(result, key)) continue;
    const prior = prev[key];
    if (typeof prior === "string") result[key] = text;
    else if (prior === null && text === "") result[key] = null;
    else
      try {
        result[key] = JSON.parse(text);
      } catch {
        if (prior != null) throw Error("Controleer de structuur");
        result[key] = text;
      }
  }
  if (!keepsShape(prev, result)) throw Error("Controleer de structuur");
  return result;
}
