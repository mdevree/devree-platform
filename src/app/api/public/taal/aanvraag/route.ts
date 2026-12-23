import {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {getPbxConfig} from "@/lib/pbx/store";
import {callbackDue} from "@/lib/pbx/core";
import {base,jsonBody,shortList} from "@/lib/pbx/taallink";
import {page} from "@/lib/pbx/taalpagina";
import {newForm,parseWebsiteRequest,intakeScope} from "@/lib/pbx/websiteCallback";
import {headers,htmlHeaders} from "@/lib/pbx/taalHeaders";

export const dynamic="force-dynamic";
export function GET(){
 return new Response(page(newForm()),{headers:htmlHeaders});
}
const reply=(status:number)=>new Response(null,{status,headers});
export async function POST(req:Request){
 if(req.headers.get("origin")!==base)return reply(403);
 try{
  const v=parseWebsiteRequest(await jsonBody(req));
  if(!v)return reply(400);
  const {number,lang,id,callId}=v;
  const cfg=await getPbxConfig();
  const owners=await prisma.user.findMany({where:{active:true,...(cfg.ownerId?{id:cfg.ownerId}:{name:{startsWith:"Melvin"}})},select:{id:true}});
  if(owners.length!==1)return reply(503);
  const who=owners[0].id,receivedAt=new Date();
  const label=new Intl.DisplayNames(["nl"],{type:"language"}).of(lang);
  const notes="Terugbellen in het "+label+" ("+lang+"). "+
    (shortList.includes(lang)?"":"Controleer of hulp in deze taal beschikbaar is. ")+
    (number.startsWith("+31")?"":"Buitenlands nummer. Controleer het land en de belkosten. ")+
    "Controleer tijdens het gesprek het nummer en de taalvoorkeur.";
  const source=intakeScope("origin",req.headers.get("x-real-ip")||"unknown");
  const scope=intakeScope("phone",number);
  const since=new Date(+receivedAt-600000);
  const submit=()=>prisma.$transaction(async tx=>{
   // Repeated clicks return the same response. Never reveal whether a number is known.
   const fingerprint=intakeScope("form",number+"|"+lang);
   const existing=await tx.pbxEvent.findUnique({where:{id:"webform:"+id}});
   if(existing)return existing.callId===fingerprint?201:409;
   if(await tx.pbxEvent.count({where:{callId:source,createdAt:{gte:since}}})>=8)return 429;
   if(await tx.pbxEvent.count({where:{callId:{startsWith:"webtaal-origin:"},createdAt:{gte:since}}})>=60)return 429;
   await tx.pbxEvent.create({data:{id:"webform:"+id,callId:fingerprint}});
   await tx.pbxEvent.create({data:{id:"weborigin:"+id,callId:source}});
   const recent=await tx.pbxEvent.findFirst({where:{callId:scope,createdAt:{gte:since}}});
   if(recent&&await tx.pbxRequest.findFirst({where:{phone:number,task:{status:{not:"afgerond"}},callId:{startsWith:"webtaal:"+lang+":"},receivedAt:{gte:since}}}))return 201;
   if(await tx.pbxEvent.count({where:{callId:scope,createdAt:{gte:since}}})>=3)throw Error("rate");
   await tx.pbxEvent.create({data:{id:"webnumber:"+id,callId:scope}});
   const task=await tx.task.create({data:{sourceKey:callId,title:"Terugbelverzoek website · "+label,
    description:notes,assigneeId:who,creatorId:who,taskKind:"callback",manualAt:receivedAt,category:"telefonie",
    dueDate:callbackDue(receivedAt,cfg.closedDates)}});
   await tx.pbxRequest.create({data:{callId,kind:"manual",phone:number,receivedAt,taskId:task.id,notes,contactCheckedAt:receivedAt}});
   return 201;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  try{return reply(await submit())}
  catch(e){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(e.code))return reply(await submit());
   throw e;
  }
 }catch(e){return reply(e instanceof Error&&e.message==="rate"?429:503)}
}
