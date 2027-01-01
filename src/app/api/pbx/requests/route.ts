import {canDialRequest,deskQueue} from "@/lib/pbx/balie";
import { voiceFields } from "@/lib/pbx/voiceMessage";
import {requestedLanguage} from "@/lib/pbx/websiteCallback";
import { dutchNumber, phoneHints } from "@/lib/pbx/phoneCards";
import { speechAccess } from "@/lib/pbx/spraakView";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function GET(req: Request) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  const url = new URL(req.url);
  const page = Math.max(1, Math.min(10000, Math.floor(Number(url.searchParams.get("page"))) || 1));
  const status = url.searchParams.get("status") || "active";
  const focus=url.searchParams.get("verzoek");
  const {shared} = await speechAccess(session.user?.id, true);
  if(focus && (!shared || !/^[a-zA-Z0-9_-]{1,100}$/.test(focus))) return new Response(null,{status:403});
  // Een taak kan meerdere oproepen bevatten. Toon ze samen vóór afhandelen.
  const selected=focus?await prisma.pbxRequest.findUnique({where:{id:focus},select:{taskId:true}}):null;
  const where = focus ? (selected?.taskId?{taskId:selected.taskId}:{id:focus}) : status === "active" ? { task: { status: { not: "afgerond" } } } : status === "done" ? { task: { status: "afgerond" } } : { taskId: null };
  const [rows, total, queue] = await Promise.all([
    prisma.pbxRequest.findMany({ where, orderBy: { receivedAt: status === "active" ? "asc" : "desc" }, skip: focus?0:(page-1)*50, take: focus?undefined:50, include: { voiceMessage: shared ? {select:voiceFields} : false, task: { include: { assignee: { select: { id:true, name:true } }, project: { select: { id:true, name:true } } } } } }),
    prisma.pbxRequest.count({ where }),
    session.user?.id?deskQueue(prisma,session.user.id):null,
  ]);
  const webIds=rows.filter(r=>requestedLanguage(r.callId)).map(r=>"webtaal-saved:"+r.id);
  const stored=new Set(webIds.length?(await prisma.pbxEvent.findMany({where:{id:{in:webIds}},select:{id:true}})).map(e=>e.id):[]);
  const outbox = await prisma.pbxOutbox.findMany({ where: { requestId: { in: rows.map(r => r.id) } }, select: { requestId: true, status:true, error:true, providerMsgId:true } });
  const providerIds = outbox.flatMap(o=>o.providerMsgId ? [o.providerMsgId] : []);
  const messages = await prisma.waMessage.findMany({ where: { evolutionMsgId: { in: providerIds } }, select: { evolutionMsgId:true, deliveryStatus:true } });
  const numbers = rows.map(r => shared && !r.contactId && !r.contactName ? dutchNumber(r.phone) : null);
  const hints = await phoneHints(numbers);
  return NextResponse.json({ rows: rows.map((r,i)=>({ ...r, canDial:canDialRequest(r,session.user?.id), canClaim:!!queue&&r.task?.assigneeId===queue&&r.task.status!=="afgerond", voiceMessage:shared && !r.recordingDeletedAt && !(r.task?.status==="afgerond" && r.task.completedAt && +r.task.completedAt<Date.now()-30*86400000)?r.voiceMessage:null, webLanguage:requestedLanguage(r.callId),canSaveLanguage:Boolean(shared),languageSaved:stored.has("webtaal-saved:"+r.id),phoneCards: hints.get(numbers[i] ?? ""), messages: outbox.filter(o=>o.requestId===r.id).map(o=>({ ...o, delivery: messages.find(m=>m.evolutionMsgId===o.providerMsgId)?.deliveryStatus ?? null })) })), total, page }, {headers:{"Cache-Control":"private, no-store"}});
}
