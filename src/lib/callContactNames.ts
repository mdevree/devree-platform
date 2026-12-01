import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const namesView = Prisma.sql`DeVreeMakelaardij_mautic.devree_telefonie_contactnamen`;
const fullName = Prisma.sql`NULLIF(CONCAT_WS(' ', NULLIF(TRIM(firstname), ''), NULLIF(TRIM(lastname), '')), '')`;

type LinkedCall = { mauticContactId: number | null; contactName: string | null };
type ContactNameRow = { id: bigint; name: string | null };

async function readNames<T>(query: Prisma.Sql): Promise<T[] | null> {
  try {
    return await prisma.$queryRaw<T[]>(query);
  } catch {
    // De gespreksgegevens blijven beschikbaar bij een storing in de aparte view.
    console.warn("Telefonie: lezen van de Mautic-naamweergave mislukt");
    return null;
  }
}

export async function resolveCallNames<T extends LinkedCall>(calls: T[]) {
  const ids = [...new Set(calls.flatMap(call => call.mauticContactId ? [call.mauticContactId] : []))];
  const rows = ids.length ? await readNames<ContactNameRow>(Prisma.sql`
    SELECT id, ${fullName} AS name FROM ${namesView} WHERE id IN (${Prisma.join(ids)})
  `) : [];
  const names = new Map(rows?.map(row => [Number(row.id), row.name]));
  return calls.map(call => {
    const id = call.mauticContactId;
    if (!id || rows === null) return { ...call, contactMissing: false };
    return { ...call, contactName: names.get(id) ?? null, contactMissing: !names.has(id) };
  });
}

// Pas het naamfilter toe vóór tellen en pagineren. De opgeslagen naam blijft
// doorzoekbaar bij ongekoppelde oproepen (bijvoorbeeld 'Kantoorhistorie').
export async function callNameFilter(query: string): Promise<Prisma.CallWhereInput> {
  if (!query) return {};
  const storedName = { contactName: { contains: query } };
  // Start bij de geïndexeerde gespreksrelaties, ook als de view een aparte definer heeft.
  const rows = await readNames<Pick<ContactNameRow, "id">>(Prisma.sql`
    SELECT names.id
    FROM (SELECT DISTINCT mauticContactId FROM calls WHERE mauticContactId IS NOT NULL) AS linked
    STRAIGHT_JOIN ${namesView} AS names ON names.id = linked.mauticContactId
    WHERE LOCATE(${query}, ${fullName}) > 0
  `);
  if (rows === null) return storedName;
  return { OR: [
    { mauticContactId: null, ...storedName },
    { mauticContactId: { in: rows.map(row => Number(row.id)) } },
  ] };
}
