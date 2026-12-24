import { keepsShape } from "./editor";
import { isDeepStrictEqual } from "node:util";
import type { PreferenceEvent } from "../whatsappPreferences";

export function readProfile(text: string | null) {
  const obj: unknown = JSON.parse(text || "{}");
  if (!obj || typeof obj !== "object" || Array.isArray(obj))
    throw Error("Ongeldig profiel");
  return obj as Record<string, unknown>;
}
export function sameProfile(
  stored: string | null,
  proposed: Record<string, unknown>,
) {
  return stored !== null && isDeepStrictEqual(readProfile(stored), proposed);
}
export function unchangedSince(
  base: unknown,
  current: string | null,
  proposed: unknown,
) {
  try {
    if (
      !(typeof base === "string" || base === null) ||
      typeof proposed !== "string"
    )
      return false;
    const a = readProfile(base),
      b = readProfile(current),
      next = readProfile(proposed);
    return (
      isDeepStrictEqual(a, b) &&
      keepsShape(b, next) &&
      ["zoekvoorkeuren_uit_gesprekken", "actuele_woonvoorkeuren"].every((k) =>
        isDeepStrictEqual(b[k], next[k]),
      )
    );
  } catch {
    return false;
  }
}
export function preferenceHistory(...sources: unknown[]) {
  const items = new Map<string, PreferenceEvent>();
  for (const source of sources) {
    if (source === undefined) continue;
    if (!Array.isArray(source)) throw Error("Ongeldige voorkeurenhistorie");
    for (const e of source) {
      if (
        !e ||
        typeof e.messageId !== "string" ||
        !e.messageId ||
        !Array.isArray(e.preferences) ||
        !Number.isFinite(Date.parse(e.receivedAt))
      )
        throw Error("Onvolledige bron");
      const prev = items.get(e.messageId);
      if (prev && !isDeepStrictEqual(prev, e))
        throw Error("Verschillende versies van dezelfde voorkeur");
      items.set(e.messageId, e);
    }
  }
  return items;
}
