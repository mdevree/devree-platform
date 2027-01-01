import {canDialRequest} from "@/lib/pbx/balie";
import {createHmac,randomBytes} from "node:crypto";
import {auth} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {deskAllowed} from "@/lib/pbx/phone";
import {callbackSource} from "@/lib/pbx/manualCallback";
import {normalizePbxPhone} from "@/lib/pbx/core";
import {allowedProbe,probeKey,probeNumber,choice,devices,preference,slot,target,type Job} from "@/lib/pbx/terugbellen";

function reply(data:unknown,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
}
async function account(){
  const id=(await auth())?.user?.id;
  if(!id || !deskAllowed(id,process.env.WEBPHONE_DESK_USER_IDS))return;
  const [user,config]=await Promise.all([
    prisma.user.findUnique({where:{id},select:{active:true}}),
    prisma.appSetting.findUnique({where:{key:"pbx.click.users"}})
  ]);
  if(!user?.active || !config)return;
  const map=config.value as Record<string,string>;
  if(!map || new Set(devices.map(n=>map[n])).size!==3 || map["602"]!==process.env.WEBPHONE_USER_ID)return;
  const employee=devices.find(n=>map[n]===id);
  if(!employee)return;
  const saved=await prisma.appSetting.findUnique({where:{key:preference(employee)}});
  return {person:id,employee,device:choice(employee,saved?.value)};
}
export async function GET(req:Request){
  const who=await account();
  if(!who)return reply(null,403);
  const id=new URL(req.url).searchParams.get("id");
  if(!id){
    const grant=who.employee==="602"?await prisma.appSetting.findUnique({where:{key:probeKey}}):null;
    return reply({device:who.device,probe:allowedProbe(grant?.value,who.employee,Date.now())});
  }
  const data=await prisma.appSetting.findUnique({where:{key:slot(who.employee)}});
  const job=data?.value as Job|undefined;
  if(!job || job.id!==id)return reply(null,404);
  return reply({state:job.state,via:job.via});
}
export async function POST(req:Request){
  if(req.headers.get("origin")!=="https://kantoor.devreemakelaardij.nl" || !req.headers.get("content-type")?.startsWith("application/json"))return reply(null,403);
  const who=await account();
  if(!who)return reply({error:"Geen terugbeltoestel gekoppeld."},403);
  const {employee,device}=who;
  const b=await req.json().catch(()=>null);
  if(b?.save && employee!=="602" && ["balie","mobiel"].includes(b.save)){
    const key=preference(employee);
    await prisma.appSetting.upsert({where:{key},create:{key,value:b.save},update:{value:b.save}});
    return reply({device:b.save});
  }
  if(b?.device!==device)return reply({error:"Je toestelkeuze is gewijzigd. Vernieuw de pagina."},409);
  if(typeof b.id!=="string"||!/^[a-zA-Z0-9_-]{1,90}$/.test(b.id))return reply(null,400);
  let number:string|null=null;
  let grantVersion:Date|null=null;
  if(b.source==="request" && b.probe===true && employee==="602" && device==="auto" && normalizePbxPhone(b.visible)==="+31103076134"){
    const grant=await prisma.appSetting.findUnique({where:{key:probeKey}});
    if(!grant || allowedProbe(grant.value,employee,Date.now())!==b.id)return reply({error:"Deze proef is niet meer beschikbaar."},409);
    const test=await prisma.pbxRequest.findFirst({where:{id:b.id,kind:"manual",phone:"+31103076134",callId:{startsWith:"test:"},
      task:{assigneeId:process.env.WEBPHONE_USER_ID,status:"open"}},select:{id:true}});
    if(!test)return reply(null,403);
    number=probeNumber;grantVersion=grant.updatedAt;
  }else if(b.source==="request"){
    const r=await prisma.pbxRequest.findUnique({where:{id:b.id},select:{phone:true,kind:true,callId:true,task:{select:{
      assigneeId:true,assignee:{select:{name:true}},status:true
    }}}});
    if(r?.task && (!canDialRequest(r,who.person)||
       (b.assigneeId!==undefined && r.task.assigneeId!==b.assigneeId)))
      return reply({error:"Controleer eerst wie dit verzoek oppakt in Telefonie."},409);
    number=target(r?.phone);
  }else if(b.source==="call"){
    const c=await prisma.call.findUnique({where:{id:b.id},select:{id:true,reason:true,status:true,direction:true,callerNumber:true}});
    if(c?.status==="ended")number=target(callbackSource(c)?.phone);
  }
  if(!number || (!grantVersion && target(b.visible)!==number))return reply({error:"Dit nummer kan niet via de centrale worden teruggebeld."},400);
  const key=slot(employee),id=randomBytes(16).toString("hex"),at=Date.now();
  const secret=process.env.PBX_SERVICE_SECRET;
  if(!secret || secret.length<32)return reply(null,503);
  const mac=createHmac("sha256",secret).update(JSON.stringify(["click-v1",employee,device,id,number,at])).digest("hex");
  const value={employee,device,id,number,at,mac,state:"pending"};
  // A fixed slot per employee and an atomic cool-down protect against double clicks across tabs.
  await prisma.appSetting.createMany({data:[{key,value:{state:"new"},updatedAt:new Date(0)}],skipDuplicates:true});
  const where={key,updatedAt:{lt:new Date(at-40000)}};
  const version=grantVersion;
  const saved=version ? await prisma.$transaction(async tx=>{
    const consumed=await tx.appSetting.updateMany({where:{key:probeKey,updatedAt:version},data:{value:{used:true}}});
    if(consumed.count!==1)throw Error("Proef gesloten");
    const result=await tx.appSetting.updateMany({where,data:{value}});
    if(result.count!==1)throw Error("Bezig");
    return result;
  }).catch(()=>({count:0})) : await prisma.appSetting.updateMany({where,data:{value}});
  return saved.count===1 ? reply({id},202) : reply({error:"Er is net al een belpoging gestart. Wacht even."},409);
}
