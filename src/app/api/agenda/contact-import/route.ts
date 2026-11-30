import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { eligibleViewing, reconcileViewingContact } from "@/lib/viewingContactImport";

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req))) return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (
    !Number.isSafeInteger(b?.systemid) ||
    b.systemid <= 0 ||
    typeof b.code !== "string" ||
    !/^\d{1,18}$/.test(b.code) ||
    typeof b.relationId !== "string" ||
    !/^\d{1,18}$/.test(b.relationId) ||
    typeof b.html !== "string" ||
    (b.kind !== undefined && b.kind !== "P" && b.kind !== "B") ||
    b.html.length > 5000
  ) {
    return NextResponse.json({ error: "Ongeldige afspraakgegevens" }, { status: 400 });
  }
  const result = await reconcileViewingContact(
    b.systemid,
    { code: b.code, relationId: b.relationId, html: b.html, kind: b.kind },
    b.dryRun === true,
  );
  return NextResponse.json(result);
}

/** The agenda itself is the durable worklist. Return just the keys needed by a signed-in CRM client. */
export async function GET(req: NextRequest) {
  if (!(await isAuthorized(req))) return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  const now = Date.now();
  const rows = await prisma.agendaAfspraak.findMany({
    where: {
      mauticContactId: null,
      agrcode: { not: null },
      relationRelationid: { not: null },
      agbegin: { gte: new Date(now - 14 * 86400000), lte: new Date(now + 30 * 86400000) },
      OR: [{ aginactive: null }, { aginactive: false }],
    },
    select: {
      systemid: true,
      agtype: true,
      agdescr: true,
      agstatus: true,
      aginactive: true,
      agrcode: true,
      relationRelationid: true,
      mauticContactId: true,
      enrichmentStatus: true,
      agbegin: true,
    },
    orderBy: { agbegin: "asc" },
  });
  return NextResponse.json(
    {
      pending: rows
        .filter((a) => eligibleViewing(a) && a.enrichmentStatus !== "needs_review")
        .map((a) => ({
          systemid: a.systemid,
          code: a.agrcode,
          relationId: a.relationRelationid,
          at: a.agbegin,
        })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
