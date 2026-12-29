import type { Prisma, Project } from "@prisma/client";
import { createHash } from "node:crypto";

type Details = Partial<
  Pick<
    Project,
    | "name"
    | "type"
    | "realworksId"
    | "address"
    | "woningAdres"
    | "woningPlaats"
    | "woningPostcode"
  >
>;
const fields = {
  id: true,
  name: true,
  type: true,
  projectStatus: true,
  status: true,
  cancelledAt: true,
  updatedAt: true,
  realworksId: true,
  address: true,
  woningAdres: true,
  woningPostcode: true,
  woningPlaats: true,
} as const;
type Candidate = Prisma.ProjectGetPayload<{ select: typeof fields }>;
export type SimilarProject = {
  id: string;
  name: string;
  place: string;
  code: string | null;
  status: string | null;
  version: string;
  lead: boolean;
  reason: "code" | "adres" | "naam";
};
export type CheckResult = {
  matches: SimilarProject[];
  separate: string | null;
};

export function objectCode(value: unknown) {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 191) throw new InvalidCode();
  const code = value.trim();
  if (!code) return null;
  if (/^SE[\s-]*\d+$/i.test(code))
    return code.toUpperCase().replace(/[\s-]/g, "");
  return code;
}
export class InvalidCode extends Error {}
export class DuplicateProject extends Error {
  constructor(public check: CheckResult) {
    super(
      check.separate
        ? "Controleer eerst de bestaande projecten."
        : "Deze Realworks-code hoort al bij een ander project.",
    );
  }
}

const norm = (s?: string | null) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
function streetKey(value?: string | null) {
  const first = norm(value)
    .split(/,|\s+te\s+(?=[^0-9]+$)/u)[0]
    .replace(/^(verkoop|aankoop|taxatie)\s*[:–-]?\s+/, "")
    .trim();
  // Only warn on whole house numbers. Keep additions, so 33, 33A and 33B stay distinct.
  const address = first.match(
    /^(.+?\p{L}\.?)\s+(\d+)(?:\s*[-/]?\s*([a-z]\d*|\d+|bis))?$/u,
  );
  return address
    ? [address[1].replace(/[.\s-]+/g, ""), address[2], address[3] || ""].join(
        "|",
      )
    : null;
}
function keys(d: Details) {
  return [d.woningAdres, d.address, d.name]
    .map(streetKey)
    .filter((v): v is string => !!v);
}
export function checkProjects(d: Details, rows: Candidate[]): CheckResult {
  const code = norm(objectCode(d.realworksId)),
    name = norm(d.name);
  const addresses = new Set(keys(d));
  const matches: SimilarProject[] = [];
  for (const p of rows) {
    const sameCode = code && norm(objectCode(p.realworksId)) === code;
    const sameType = p.type === (d.type || "VERKOOP");
    if (!sameType && !sameCode) continue;
    const sameAddress = keys(p).some((k) => addresses.has(k));
    if (!sameCode && !sameAddress && (!name || name !== norm(p.name))) continue;
    const postcode = (v?: string | null) => norm(v).replace(/\s/g, "");
    const locationConflict = Boolean(
      (postcode(d.woningPostcode) &&
        postcode(p.woningPostcode) &&
        postcode(d.woningPostcode) !== postcode(p.woningPostcode)) ||
        (norm(d.woningPlaats) &&
          norm(p.woningPlaats) &&
          norm(d.woningPlaats) !== norm(p.woningPlaats)) ||
        (d.woningAdres &&
          p.woningAdres &&
          streetKey(d.woningAdres) !== streetKey(p.woningAdres)),
    );
    const legacyLead = p.projectStatus === null && p.status === "lead";
    matches.push({
      id: p.id,
      name: p.name,
      place: [p.woningAdres || p.address, p.woningPostcode, p.woningPlaats]
        .filter(Boolean)
        .join(" "),
      code: p.realworksId,
      status: legacyLead ? "LEAD" : p.projectStatus,
      version: p.updatedAt.toISOString(),
      lead:
        sameType &&
        !locationConflict &&
        (legacyLead || p.projectStatus === "LEAD") &&
        !p.cancelledAt &&
        p.status !== "geannuleerd",
      reason: sameCode ? "code" : sameAddress ? "adres" : "naam",
    });
  }
  matches.sort(
    (a, b) =>
      Number(b.reason === "code") - Number(a.reason === "code") ||
      b.version.localeCompare(a.version) ||
      a.id.localeCompare(b.id),
  );
  // A separate assignment must be explicitly confirmed again when the selection changes.
  const separate =
    matches.length && !matches.some((p) => p.reason === "code")
      ? createHash("sha256")
          .update(
            JSON.stringify([
              name,
              d.type || "VERKOOP",
              code,
              [...addresses],
              norm(d.woningPostcode),
              norm(d.woningPlaats),
              matches,
            ]),
          )
          .digest("hex")
      : null;
  return { matches, separate };
}

export async function inspectProjects(
  tx: Prisma.TransactionClient,
  d: Details,
) {
  const type = d.type || "VERKOOP";
  if (!["VERKOOP", "TAXATIE", "AANKOOP"].includes(type))
    throw new InvalidCode();
  // De agenda gebruikt één objectcode over alle projectsoorten heen.
  const rows = await tx.project.findMany({
    where: objectCode(d.realworksId)
      ? { OR: [{ type }, { realworksId: { not: null } }] }
      : { type },
    select: fields,
  });
  return checkProjects(d, rows);
}
export async function guardCreation(
  tx: Prisma.TransactionClient,
  d: Details,
  confirmation: unknown,
) {
  const result = await inspectProjects(tx, d);
  if (
    result.matches.length &&
    (!result.separate || result.separate !== confirmation)
  )
    throw new DuplicateProject(result);
}

export async function guardProjectEdit(
  tx: Prisma.TransactionClient,
  current: Pick<Project, "id" | "type" | "realworksId">,
  input: {
    type?: string;
    realworksId?: string | null;
    projectStatus?: string | null;
  },
) {
  if (
    input.projectStatus !== "ACTIEF" &&
    input.realworksId === undefined &&
    (!input.type || input.type === current.type)
  )
    return;
  const code = objectCode(
    input.realworksId === undefined ? current.realworksId : input.realworksId,
  );
  if (input.realworksId !== undefined) input.realworksId = code;
  if (
    !code ||
    (input.projectStatus !== "ACTIEF" &&
      current.realworksId === code &&
      (!input.type || input.type === current.type))
  )
    return;
  const type = (input.type ?? current.type) as Project["type"];
  const check = await inspectProjects(tx, { type, realworksId: code });
  const matches = check.matches.filter((p) => p.id !== current.id);
  if (matches.length) throw new DuplicateProject({ matches, separate: null });
}
