import {prisma} from "@/lib/prisma";
import {getPbxConfig} from "@/lib/pbx/store";
import {callbackDue} from "@/lib/pbx/core";
import {base,bucket,claimId,details,jsonBody,languages,taskKey,unseal} from "@/lib/pbx/taallink";
import {page} from "@/lib/pbx/taalpagina";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY"};
const reply=(status:number)=>new Response(null,{status,headers});
export function GET(){
 return new Response(page(),{headers:{...headers,"Content-Type":"text/html; charset=utf-8",
  "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https://www.devreemakelaardij.nl/wp-content/uploads/; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}
export async function POST(req:Request){
 if(req.headers.get("origin")!==base)return reply(403);
 try{
  const body=await jsonBody(req);
  const t=unseal(body?.token,Math.floor(Date.now()/1000));
  if(!t)return reply(400);
  const preview=body.action==="preview";
  if(preview ? Object.hasOwn(body,"lang") : Object.hasOwn(body,"action") || !languages.includes(body.lang))return reply(400);
  const callId=taskKey(t.id);
  const claimed=await prisma.pbxEvent.findUnique({where:{id:claimId(t.id)},select:{callId:true}});
  if(claimed?.callId!=="linklimiet:"+bucket(t.phone))return reply(404);
  // Only release the last four digits of a verified, claimed mobile number.
  // Never create a task or consume this link while displaying the destination.
  if(preview)return Response.json({last4:t.phone.slice(-4)},{headers});
  const cfg=await getPbxConfig();
  const owners=await prisma.user.findMany({where:{active:true,...(cfg.ownerId?{id:cfg.ownerId}:{name:{startsWith:"Melvin"}})},select:{id:true}});
  if(owners.length!==1)return reply(503);
  const who=owners[0].id,receivedAt=new Date(),notes=details(body.lang);
  const existing=await prisma.pbxRequest.findUnique({where:{callId},select:{id:true}});
  if(existing)return reply(409);
  await prisma.$transaction(async tx=>{
    const task=await tx.task.create({data:{sourceKey:callId,title:"Terugbelverzoek · "+new Intl.DisplayNames(["nl"],{type:"language"}).of(body.lang),
      description:notes,assigneeId:who,creatorId:who,taskKind:"callback",manualAt:receivedAt,category:"telefonie",
      dueDate:callbackDue(receivedAt,cfg.closedDates)}});
    await tx.pbxRequest.create({data:{callId,kind:"manual",phone:t.phone,receivedAt,taskId:task.id,notes,contactCheckedAt:receivedAt}});
  });
  return reply(201);
 }catch(e){return reply((e as {code?:string})?.code==="P2002"?409:503)}
}
