import { missingPeer, readCards, sameChoice } from "@/lib/pbx/phoneCards";
import { automaticSpeechIds, speechAccess, speechLinks } from "@/lib/pbx/spraakView";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";

/**
 * PATCH /api/calls/[id]/contact
 * Koppel of ontkoppel een Mautic contact aan/van een gesprek
 * Body: { mauticContactId: number | null, contactName?: string | null }
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  if (id.toLowerCase().startsWith("pbxspraak-")) return NextResponse.json({error:"Afgeschermd gesprek"},{status:403});
  const { mauticContactId, contactName, fromPhone, card: previous } = await request.json();

  if (fromPhone === true) {
    const {shared} = await speechAccess(session.user?.id, true);
    if (!shared) return new Response(null,{status:403});
    const row = await prisma.call.findUnique({where:{id}});
    const pair = (await speechLinks(shared,id)).get(id);
    if (!pair || !(await automaticSpeechIds(shared)).has(pair.id)) return new Response(null,{status:409});
    const phone = row && missingPeer(row,Boolean(pair));
    if (!row || row.status!=="ended" || !phone || !Number.isSafeInteger(mauticContactId))
      return new Response(null,{status:409});
    const fresh = await readCards(phone).catch(()=>null);
    const card = sameChoice(fresh,mauticContactId,previous);
    if (!card) return new Response(null,{status:409});
    const result = await prisma.call.updateMany({
      where:{id, updatedAt:row.updatedAt, mauticContactId:null, NOT:{id:{startsWith:"pbxspraak-"}}},
      data:{mauticContactId:card.id,contactName:card.name||null},
    });
    return new Response(null,{status:result.count===1 ? 204 : 409});
  }

  const call = await prisma.call.update({
    where: { id, NOT:{id:{startsWith:"pbxspraak-"}} },
    data: {
      mauticContactId: mauticContactId ?? null,
      contactName: contactName ?? null,
    },
  });

  return NextResponse.json({ success: true, call });
}
