import { prisma } from "@/lib/prisma";
export async function knownAddress(projectId: string | null, address: string) {
  if (!projectId) return;
  const p = await prisma.project.findUnique({
    where: { id: projectId },
    select: { woningAdres: true, woningPostcode: true, woningPlaats: true },
  });
  if (!p?.woningAdres || !p.woningPostcode || !p.woningPlaats) return;
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    ![
      p.woningAdres + p.woningPlaats,
      p.woningAdres + p.woningPostcode,
      p.woningAdres + p.woningPostcode + p.woningPlaats,
    ].some((v) => clean(v) === clean(address))
  )
    return;
  const candidates = await prisma.knowledgeSource.findMany({
    where: {
      reportAddress: p.woningAdres,
      reportPostcode: p.woningPostcode,
      reportCity: p.woningPlaats,
      latitude: { not: null },
      longitude: { not: null },
    },
    take: 2,
    select: { latitude: true, longitude: true },
  });
  const [row] = candidates;
  if (candidates.length !== 1 || !row?.latitude || !row.longitude) return;
  return { lat: row.latitude, lon: row.longitude, t: 0, accuracy: 0 };
}
