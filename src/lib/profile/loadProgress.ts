import { prisma } from "@/lib/prisma";
import { searchProgress, type SearchEvidence } from "./searchProgress";
export async function loadProgress(
  contact: number,
  ring?: { id: string; project: string | null },
) {
  const rows = await prisma.$queryRaw<
    SearchEvidence[]
  >`SELECT call_ref,project_id,happened,latest,checked_at,stage,received_via,relaxed,same_area,priority_promise,similar FROM dv_search_flow WHERE contact_id=${contact} ORDER BY happened DESC LIMIT 2`;
  if (
    !rows.length ||
    (rows.length === 2 && Number(rows[0].happened) === Number(rows[1].happened))
  )
    return null;
  return searchProgress(rows[0], ring);
}
