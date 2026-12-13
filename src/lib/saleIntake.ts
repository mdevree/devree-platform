import type { Prisma } from "@prisma/client";
import { localInstant } from "./office/time";
import { decodeRealworksMask, stringValue, type OtdProjectData, type realworksPropertyImport } from "./otd";

type Candidate = {
  realworksId: string | null;
  realworksSystemId: string | null;
  realworksProjectSystemId: string | null;
  woningAdres: string | null;
  woningPostcode: string | null;
  woningPlaats: string | null;
  projectStatus: string | null;
  status: string;
  cancelledAt: Date | null;
};

const readOnlyStages = new Set(["GEANNULEERD", "AFGEROND", "MONDELING_AKKOORD"]);
const noCompletion = new Set(["GEPASSEERD", "ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV"]);

// Skip the entire form in these three stages, including tariffs, default costs
// and the subsequent opdrachtgever link. Other active sales can still receive
// ordinary metadata. Their stage can only change under the transport rule.
export function intakeReadOnly(p: Pick<Candidate, "projectStatus" | "status" | "cancelledAt">) {
  return !!p.cancelledAt || readOnlyStages.has(p.projectStatus ?? "") ||
    readOnlyStages.has(normalized(p.status)?.replace(/ /g, "_") ?? "");
}

function normalized(value?: string | null) {
  return value?.trim().toUpperCase().replace(/\s+/gu, " ") || null;
}

function mismatch(a?: string | null, b?: string | null) {
  return !!a && !!b && normalized(a) !== normalized(b);
}

// The extension observes a request before Realworks confirms it. Never infer
// a new sales stage from this signal. Retain the historical transport rule
// only for an unambiguous final sale and a non-conflicting object identity.
export function assessSaleIntake(
  candidates: Candidate[],
  otd: OtdProjectData,
  fields: Record<string, unknown>,
  disposition: ReturnType<typeof realworksPropertyImport>,
): { ignoredReason?: string; completed: boolean } {
  const ignore = (ignoredReason: string) => ({ ignoredReason, completed: false });
  if (candidates.length > 1) return ignore("Meerdere verkoopprojecten bij deze Realworks-sleutels");
  const p = candidates[0];
  if (p && intakeReadOnly(p)) return ignore("Beschermde projectfase, formulier en opdrachtgever niet overgenomen");
  const system = otd.realworksSystemId;
  const code = otd.realworksObjectCode;
  const project = otd.realworksProjectSystemId;
  if (mismatch(stringValue(fields.objectcode), stringValue(fields.lisnr))) {
    return ignore("Tegenstrijdige Realworks-objectcodes");
  }

  const conditional = otd.statusCode === "4" || /^VERKOCHT (?:O\.?V\.?|ONDER VOORBEHOUD)$/.test(normalized(otd.statusLabel) ?? "");
  const sold = disposition === "completed" || disposition === "sold";
  if (sold) {
    const mask = decodeRealworksMask(fields.lisstate, fields.lisstate__MASK);
    const labels = [stringValue(fields.lisstate_label), mask !== otd.statusCode ? mask : null];
    if ((otd.statusCode && otd.statusCode !== "6") ||
        labels.some((label) => label && normalized(label) !== "VERKOCHT")) {
      return ignore("Geen eenduidige definitieve verkoopstatus");
    }
    const condition = stringValue(fields.lissalecon_label) ?? decodeRealworksMask(fields.lissalecon, fields.lissalecon__MASK);
    if (condition && /huur|per (?:maand|jaar|week)/i.test(condition)) {
      return ignore("Verhuurconditie bij verkoopstatus");
    }
    if ((!system && !code) || (system && !/^[1-9]\d+$/.test(system)) || (code && !/^SE\d{4,8}$/.test(code))) {
      return ignore("Verkocht object zonder geldige Realworks-objectsleutel");
    }
  }

  if (!p) {
    if (disposition === "cancelled") return ignore("Object geannuleerd in Realworks");
    if (disposition === "sold") return ignore("Verkocht zonder verstreken transportdatum");
    if (disposition === "completed") return ignore("Geen bestaande verkoopopdracht voor dit transport");
    return { completed: false };
  }
  const exact = !!((system && (p.realworksSystemId === system || p.realworksId === system)) ||
    (code && p.realworksId === code));
  const legacySystem = p.realworksId && /^\d+$/.test(p.realworksId) ? p.realworksId : null;
  if (mismatch(p.realworksSystemId, system) || mismatch(p.realworksProjectSystemId, project) ||
      mismatch(legacySystem, system) || (!legacySystem && mismatch(p.realworksId, code)) ||
      mismatch(p.woningAdres, otd.object.adres) || mismatch(p.woningPlaats, otd.object.plaats) ||
      mismatch(p.woningPostcode?.replace(/\s/g, ""), otd.object.postcode?.replace(/\s/g, ""))) {
    return ignore("Objectidentiteit of adres wijkt af van het verkoopproject");
  }
  const protectedProject = noCompletion.has(p.projectStatus ?? "") ||
    noCompletion.has(normalized(p.status)?.replace(/ /g, "_") ?? "");
  if (!exact && (disposition !== "regular" || conditional || protectedProject || p.projectStatus === "VERKOCHT" ||
      ((p.realworksId || p.realworksSystemId) && (system || code)))) {
    return ignore("Onvoldoende bewijs voor koppeling aan dit verkoopproject");
  }

  return { completed: disposition === "completed" && exact && !protectedProject };
}

// Run inside the same serializable transaction as the project lookup and write.
// Realworks only supplied a calendar day. A manual decision anywhere on or
// after that day takes precedence over an unconfirmed browser submission.
export async function transportBlocked(tx: Prisma.TransactionClient, id: string, transport: unknown, now: Date) {
  const match = stringValue(transport)?.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!match) return true;
  const start = localInstant(`${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}T00:00`);
  if (!start) return true;
  const pending = await tx.projectProposal.findFirst({
    where: { projectId: id, OR: [
      { status: "ACCEPTING" },
      { status: "OPEN", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    ] },
    select: { id: true },
  });
  if (pending) return true;
  const correction = await tx.officeChange.findFirst({
    where: { domain: "project", recordId: id, createdAt: { gte: start }, actor: { not: "system:verkoopstatus" } },
    select: { id: true },
  });
  return !!correction;
}
