import { isDeepStrictEqual } from "node:util";

type RecordValue = Record<string, unknown>;
function record(x: unknown): x is RecordValue {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

// Only the order of complete HARD/SOFT rules may vary. Keep every rule,
// including duplicates and unknown properties, and never sort the source.
function comparisonCopy(input: unknown) {
  if (!record(input) || !Array.isArray(input.searchers)) return null;
  const searchers = [];
  for (const searcher of input.searchers) {
    if (!record(searcher)) return null;
    const { criteria, sourceDetails } = searcher;
    if (!record(criteria) || !record(sourceDetails) ||
        JSON.stringify(criteria) !== JSON.stringify(sourceDetails)) return null;
    const rules = criteria.hardSoftCriteria;
    if (!Array.isArray(rules) || !rules.every(rule =>
        record(rule) && typeof rule.criteriaName === "string" && rule.criteriaName.trim() &&
        (rule.criteriaType === "HARD" || rule.criteriaType === "SOFT"))) return null;
    const sorted = rules.map(rule => JSON.stringify(rule)).sort();
    searchers.push({
      ...searcher,
      criteria: { ...criteria, hardSoftCriteria: sorted },
      sourceDetails: { ...sourceDetails, hardSoftCriteria: sorted },
    });
  }
  return { ...input, searchers };
}

export function sameRealworks(left: unknown, right: unknown): boolean {
  if (JSON.stringify(left) === JSON.stringify(right)) return true;
  const before = comparisonCopy(left);
  return before !== null && JSON.stringify(before) === JSON.stringify(comparisonCopy(right));
}

type Contact = { id: number; zoekerData: string | null; contactTypeZoeker?: string | null };
type Mirror = {
  write: (id: number, fields: { zoeker_data: string; contact_type_zoeker: number },
          signal: AbortSignal) => Promise<{id:number} | null>;
  read: (id: number, signal: AbortSignal) => Promise<Contact | null>;
};

export function matchesSearcherFlag(flag: Contact["contactTypeZoeker"], active: boolean) {
  return flag === (active ? "1" : "0") || flag === String(active);
}

function existingProfile(value: string | null): RecordValue {
  try {
    const parsed: unknown = JSON.parse(value || "{}");
    return record(parsed) ? parsed : { previousValue: parsed };
  } catch {
    return { previousText: value };
  }
}

// Called inside the existing per-contact lock. The current GET is authoritative,
// including after an ambiguous PATCH. Never retry a write here or change a flag
// in isolation. Keep non-Realworks fields intact and verify them on readback.
export async function mirrorSearchProfile(
  contactId: number, contact: Contact, realworks: RecordValue, active: boolean, api: Mirror,
) {
  if (contact.id !== contactId) throw new Error("Unexpected Mautic profile");
  const existing = existingProfile(contact.zoekerData);
  if (sameRealworks(existing.realworks, realworks)) {
    return matchesSearcherFlag(contact.contactTypeZoeker, active) ? "unchanged" : "flag_mismatch";
  }

  const expected = JSON.stringify({ ...existing, realworks });
  const result = await api.write(contactId, {
    zoeker_data: expected, contact_type_zoeker: active ? 1 : 0,
  }, AbortSignal.timeout(20000)).catch(() => null);

  const saved = await api.read(contactId, AbortSignal.timeout(20000));
  if ((result && Number(result.id) !== contactId) || !saved || saved.id !== contactId ||
      !saved.zoekerData || (saved.zoekerData !== expected &&
        !isDeepStrictEqual(existingProfile(saved.zoekerData), JSON.parse(expected)))) {
    throw new Error("Mautic search profile readback failed");
  }
  return matchesSearcherFlag(saved.contactTypeZoeker, active) ? "verified" : "flag_mismatch";
}
