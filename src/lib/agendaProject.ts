import { prisma } from "./prisma";

type ProjectCode = {
  id: string;
  realworksId: string | null;
  cancelledAt?: Date | null;
  projectStatus?: string | null;
  type?: string;
};
export function usableProject(p: ProjectCode) {
  const code = p.realworksId || "";
  const type = code.startsWith("SE")
    ? "VERKOOP"
    : /^A\d/.test(code)
      ? "AANKOOP"
      : /^T\d/.test(code)
        ? "TAXATIE"
        : null;
  return (
    !p.cancelledAt &&
    p.projectStatus !== "GEANNULEERD" &&
    (!type || !p.type || type === p.type)
  );
}
export function uniqueCodes<T extends ProjectCode>(rows: T[]) {
  const found = new Map<string, T | null>();
  for (const p of rows) {
    if (p.realworksId)
      found.set(
        p.realworksId,
        found.has(p.realworksId) || !usableProject(p) ? null : p,
      );
  }
  return found;
}

export async function oneProject(code: string) {
  const rows = await prisma.project.findMany({
    where: { realworksId: code },
    take: 2,
  });
  if (rows.length > 1)
    throw Error("Dubbele objectcode. Controleer het project in Kantoor.");
  if (rows[0] && !usableProject(rows[0]))
    throw Error("Controleer het project in Kantoor.");
  return rows[0] ?? null;
}

type Visit = {
  aglocation: string | null;
  agbegin: Date | null;
  agobjcode: string | null;
};
type Valuation = {
  id: string;
  createdAt: Date;
  woningAdres: string | null;
  woningPlaats: string | null;
  woningPostcode: string | null;
  realworksId: string | null;
};
const norm = (s: string) =>
  s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
export function valuationMatch(
  a: Visit,
  projects: Valuation[],
  mail: Set<string>,
) {
  if (!a.agbegin || !a.aglocation || !/^T[1-9]\d{5}$/.test(a.agobjcode || ""))
    return null;
  const location = norm(a.aglocation);
  const hits = projects.filter((p) => {
    if (!p.woningAdres || !p.woningPlaats || !p.woningPostcode) return false;
    const pc = norm(p.woningPostcode).replace(/ /g, "");
    const street = norm(p.woningAdres.split(",")[0]);
    const city = norm(p.woningPlaats);
    if (!/^[1-9]\d{3}[a-z]{2}$/.test(pc) || !/\d/.test(street) || !city)
      return false;
    return [pc, pc.slice(0, 4) + " " + pc.slice(4)].some(
      (zip) =>
        location === [zip, city, street].join(" ") ||
        location === street + ", " + zip + " " + city,
    );
  });
  const p = hits[0];
  if (hits.length !== 1 || (p.realworksId && p.realworksId !== a.agobjcode))
    return null;
  const days = (a.agbegin.getTime() - p.createdAt.getTime()) / 86400000;
  if (days < -7 || days > 60 || mail.size > 1 || (mail.size && !mail.has(p.id)))
    return null;
  return { id: p.id, proven: mail.has(p.id) };
}
