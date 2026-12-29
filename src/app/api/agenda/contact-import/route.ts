import { recoverAppointment, isRecoveryKind } from "@/lib/agendaRecovery";
import { feedKey, maxAge, type Snapshot } from "@/lib/ical";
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
  if (b.recovery === true) {
    if (!process.env.N8N_WEBHOOK_SECRET || req.headers.get("x-webhook-secret")!==process.env.N8N_WEBHOOK_SECRET)
      return NextResponse.json({}, {status:403});
    if (typeof b.start!=="string"||typeof b.end!=="string"||!isRecoveryKind(b.type)||b.kind!=="P")
      return NextResponse.json({}, {status:400});
    return NextResponse.json({status:await recoverAppointment(b,b.dryRun===true)}, {headers:{"Cache-Control":"private, no-store"}});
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
  if (req.nextUrl.searchParams.get("recovery")==="1") {
    if (!process.env.N8N_WEBHOOK_SECRET || req.headers.get("x-webhook-secret")!==process.env.N8N_WEBHOOK_SECRET)
      return NextResponse.json({}, {status:403});
    const snapshot=await prisma.appSetting.findUnique({where:{key:feedKey}});
    const feed=snapshot?.value as unknown as Snapshot|undefined;
    const slots=new Map(feed && now/1000-feed.at<maxAge ? feed.slots.map(s=>[s[0],s]):[]);
    const rows=slots.size?await prisma.agendaAfspraak.findMany({
      where:{employeeEmployeeid:756270,agstatus:"Definitief",aginactive:false,mauticContactId:null,contactNaam:null,
        contactTelefoon:null,contactEmail:null,leadId:null,OR:[{enrichmentStatus:null},{enrichmentStatus:{in:["ok","no_project"]}}],
        agbegin:{gte:new Date(now),lte:new Date(now+30*86400000)}},
      select:{systemid:true,agtype:true,agrcode:true,relationRelationid:true,agbegin:true,agend:true},orderBy:{agbegin:"asc"}
    }):[];
    const pending=rows.filter(a=>{
      const slot=slots.get(a.systemid);
      return slot && a.agbegin?.getTime()===slot[1]*1000 && a.agend?.getTime()===slot[2]*1000 &&
        isRecoveryKind(a.agtype) && [a.agrcode,a.relationRelationid].every(x=>/^[1-9]\d{0,17}$/.test(x||""));
    }).map(a=>({systemid:a.systemid,code:a.agrcode,relationId:a.relationRelationid,at:a.agbegin,type:a.agtype}));
    return NextResponse.json({pending},{headers:{"Cache-Control":"private, no-store"}});
  }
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
