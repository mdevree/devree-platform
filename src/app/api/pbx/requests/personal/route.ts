import {claimCallback,deskQueue,visibleCallbacks} from "@/lib/pbx/balie";
import {confirm,pending} from "@/lib/pbx/terugvraag";
import {searchContactByPhone} from "@/lib/mautic";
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
  const queue=await deskQueue(prisma,id);
  const where=visibleCallbacks(id,queue);
  if(new URL(req.url).searchParams.get("details")!=="1") {
    const question=await pending(prisma,id).catch(()=>{console.warn("Terugbelvraag niet beschikbaar");return null;});
    return NextResponse.json({count:await prisma.task.count({where}),question:question?.view??null},{headers});
  }
  const {shared}=await speechAccess(id,true);
  const tasks=await prisma.task.findMany({
    where,orderBy:[{dueDate:"asc"},{createdAt:"asc"}],
    select:{id:true,assigneeId:true,dueDate:true,status:true,updatedAt:true,
      pbxRequests:{orderBy:{receivedAt:"desc"},select:{id:true,updatedAt:true,kind:true,contactName:true,phone:true,receivedAt:true,notes:true,voiceMessage:shared?{select:voiceFields}:false}}},
  });
  return NextResponse.json({tasks:tasks.map(t=>({...t,general:t.assigneeId===queue}))},{headers});
}

export async function PATCH(req:Request) {
  const id=(await auth())?.user?.id;
  if(!id) return new Response(null,{status:401});
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json")return new Response(null,{status:415});
  const body=await req.json().catch(()=>null);
  if(body?.action==="claim"){
    if(typeof body.id!=="string"||typeof body.updatedAt!=="string")return new Response(null,{status:400});
    try{
      const ok=await prisma.$transaction(tx=>claimCallback(tx,id,body.id,body.updatedAt),
        {isolationLevel:"Serializable",maxWait:1000,timeout:4500});
      return NextResponse.json({ok},{status:ok?200:409,headers});
    }catch(e){
      if((e as {code?:string}).code==="P2034")return NextResponse.json({ok:false},{status:409,headers});
      return new Response(null,{status:503});
    }
  }
  if(body?.action==="confirm-call"){
    if(typeof body.token!=="string"||!/^[a-f0-9]{64}$/.test(body.token)||typeof body.done!=="boolean")
      return new Response(null,{status:400});
    try{
      const current=await pending(prisma,id);
      if(!current || current.view.token!==body.token)return new Response(null,{status:409});
      if(body.done && (await searchContactByPhone(current.number,true))?.id!==current.contact)
        return new Response(null,{status:409});
      const ok=await prisma.$transaction(tx=>confirm(tx,id,body.token,body.done),
        {isolationLevel:"Serializable",maxWait:1000,timeout:4500});
      return NextResponse.json({ok},{status:ok?200:409,headers});
    }catch{return new Response(null,{status:503});}
  }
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
