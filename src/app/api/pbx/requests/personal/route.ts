import { speechAccess } from "@/lib/pbx/spraakView";
import { voiceFields } from "@/lib/pbx/voiceMessage";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logChange } from "@/lib/office/audit";

const headers={"Cache-Control":"private, no-store"};

export async function GET(req:Request) {
  const id=(await auth())?.user?.id;
  if(!id) return new Response(null,{status:401});
  const where={assigneeId:id,assignee:{active:true},status:{in:["open","bezig","wacht_op_klant"]},
    pbxRequests:{some:{kind:{in:["callback","manual"]}}}};
  if(new URL(req.url).searchParams.get("details")!=="1") {
    return NextResponse.json({count:await prisma.task.count({where})},{headers});
  }
  const {shared}=await speechAccess(id,true);
  const tasks=await prisma.task.findMany({
    where,orderBy:[{dueDate:"asc"},{createdAt:"asc"}],
    select:{id:true,dueDate:true,status:true,updatedAt:true,
      pbxRequests:{orderBy:{receivedAt:"desc"},select:{id:true,updatedAt:true,kind:true,contactName:true,phone:true,receivedAt:true,notes:true,voiceMessage:shared?{select:voiceFields}:false}}},
  });
  return NextResponse.json({tasks},{headers});
}

export async function PATCH(req:Request) {
  const id=(await auth())?.user?.id;
  if(!id) return new Response(null,{status:401});
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json")return new Response(null,{status:415});
  const body=await req.json().catch(()=>null);
  if(!body || typeof body.id!=="string" || typeof body.updatedAt!=="string" || !Array.isArray(body.requests))
    return new Response(null,{status:400});
  const done=await prisma.$transaction(async tx=>{
    const current=await tx.task.findFirst({
      where:{id:body.id,assigneeId:id,assignee:{active:true},status:{in:["open","bezig","wacht_op_klant"]}},
      include:{pbxRequests:{select:{id:true,updatedAt:true,kind:true}}},
    });
    if(!current || current.updatedAt.toISOString()!==body.updatedAt || current.pbxRequests.length===0 ||
      current.pbxRequests.length!==body.requests.length ||
      current.pbxRequests.some(r=>!["callback","manual"].includes(r.kind)||!body.requests.some((seen:{id?:string;updatedAt?:string}|null)=>seen?.id===r.id && seen.updatedAt===r.updatedAt.toISOString())))return false;
    const now=new Date();
    const changes={status:"afgerond",manualAt:now,completedAt:now,reviewGroup:null};
    const updated=await tx.task.updateMany({where:{id:current.id,updatedAt:current.updatedAt,assigneeId:id},data:changes});
    if(updated.count!==1)return false;
    await tx.taskHistory.create({data:{taskId:current.id,previousStatus:current.status,nextStatus:changes.status,actor:id,
      evidenceKey:current.evidenceKey,explanation:"Handmatig afgehandeld via Mijn terugbelverzoeken."}});
    await logChange(tx,"taak",current.id,id,"afgehandeld",current,{...current,...changes});
    return true;
  },{isolationLevel:"Serializable"});
  return NextResponse.json({done},{status:done?200:409,headers});
}
