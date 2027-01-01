import {withProfileLock} from "@/lib/contactProfileLock";
import {requestedLanguage,intakeScope,websiteNumber} from "@/lib/pbx/websiteCallback";
import { dutchNumber, readCards, sameChoice } from "@/lib/pbx/phoneCards";
import { speechAccess } from "@/lib/pbx/spraakView";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getContact } from "@/lib/mautic";
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  const { id } = await params;
  const row = await prisma.pbxRequest.findUnique({ where: { id }, include: { task: true } });
  if (!row) return new Response(null, { status: 404 });
  const b = await req.json();
  const stale=()=>NextResponse.json({error:"Het verzoek is al gewijzigd. Vernieuw de lijst."},{status:409});
  if (b.split === true && row.task) {
    if(b.taskUpdatedAt!==row.task.updatedAt.toISOString())return stale();
    const original=row.task;
    const { title,description,priority,dueDate,category,assigneeId,creatorId,projectId } = row.task;
    const split=await prisma.$transaction(async tx => {
      const match=await tx.task.updateMany({where:{id:original.id,updatedAt:original.updatedAt,
        pbxRequests:{some:{id}}},data:{updatedAt:new Date()}});
      if(!match.count || await tx.pbxRequest.count({where:{taskId:original.id}})<2)return false;
      const task = await tx.task.create({ data: { title,description,priority,dueDate,category,assigneeId,creatorId,projectId } });
      await tx.pbxRequest.update({ where: { id }, data: { taskId: task.id } });
      return true;
    });
    if(!split)return stale();
  } else if (b.status !== undefined || b.dueDate !== undefined || b.assigneeId !== undefined) {
    if (!row.taskId) return NextResponse.json({ error: "Geen terugbeltaak" }, { status: 400 });
    if (b.status !== undefined && !["open","bezig","wacht_op_klant","afgerond"].includes(b.status)) return new Response(null,{status:400});
    if (b.dueDate !== undefined && !Number.isFinite(Date.parse(b.dueDate))) return new Response(null,{status:400});
    if (b.assigneeId && !await prisma.user.findFirst({where:{id:b.assigneeId,active:true}})) return new Response(null,{status:400});
    if(!row.task || b.taskUpdatedAt!==row.task.updatedAt.toISOString())return stale();
    const update=await prisma.task.updateMany({ where: { id: row.taskId,updatedAt:row.task.updatedAt,assigneeId:row.task.assigneeId }, data: {
      ...(b.status !== undefined ? { manualAt:new Date(),reviewGroup:null,status:b.status, completedAt:b.status === "afgerond" ? (row.task?.completedAt ?? new Date()) : null } : {}),
      ...(b.dueDate ? { dueDate:new Date(b.dueDate) } : {}), ...(b.assigneeId ? {assigneeId:b.assigneeId} : {}),
    } });
    if(update.count!==1)return stale();
  } else if (b.contactId !== undefined) {
    if (!Number.isSafeInteger(b.contactId) || b.contactId < 1) return new Response(null,{status:400});
    if(requestedLanguage(row.callId)&&row.phone){
      const number=row.phone;
      if(!(await speechAccess(session.user?.id,true)).shared)return new Response(null,{status:403});
      try{
        return await withProfileLock(intakeScope("save",number),async()=>{
          if(await prisma.pbxEvent.findUnique({where:{id:"webtaal-saved:"+id}}))return NextResponse.json({error:"Taal al opgeslagen. Controleer de contactkaart."},{status:409});
          const c=await getContact(b.contactId);
          if(!c||c.id!==b.contactId||![c.phone,c.mobile].some(n=>websiteNumber(n)===number))
            return NextResponse.json({error:"Het nummer komt niet overeen met de contactkaart."},{status:409});
          if(b.fromPhone===true&&!sameChoice(await readCards(number),b.contactId,b.card))return new Response(null,{status:409});
          const ok=await prisma.pbxRequest.updateMany({where:{id,updatedAt:row.updatedAt},data:{
            contactId:c.id,contactName:[c.firstname,c.lastname].filter(Boolean).join(" ").trim()||null,contactCheckedAt:new Date()
          }});
          return new Response(null,{status:ok.count===1?204:409});
        });
      }catch{return NextResponse.json({error:"Controleer de contactkoppeling en probeer het opnieuw."},{status:409})}
    }
    if (b.fromPhone === true) {
      const {shared} = await speechAccess(session.user?.id,true);
      if (!shared) return new Response(null,{status:403});
      const phone = dutchNumber(row.phone);
      if (!phone || row.contactId || row.contactName) return new Response(null,{status:409});
      const fresh = await readCards(phone).catch(()=>null);
      const card = sameChoice(fresh,b.contactId,b.card);
      if (!card) return new Response(null,{status:409});
      const result = await prisma.pbxRequest.updateMany({
        where:{id,updatedAt:row.updatedAt,contactId:null},
        data:{contactId:card.id,contactName:card.name||null,contactCheckedAt:new Date()},
      });
      return new Response(null,{status:result.count===1 ? 204 : 409});
    }
    const c = await getContact(b.contactId);
    if (!c) return new Response(null,{status:404});
    await prisma.pbxRequest.update({where:{id},data:{contactId:c.id,contactName:`${c.firstname} ${c.lastname}`.trim()}});
  } else if (typeof b.notes === "string" && b.notes.length <= 10000) {
    await prisma.pbxRequest.update({where:{id},data:{notes:b.notes}});
  } else return new Response(null,{status:400});
  return NextResponse.json({ ok:true });
}
