import {createHmac} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {pbxServiceAuthorized} from "@/lib/pbx/auth";
import {devices,slot,valid,type Job} from "@/lib/pbx/terugbellen";
const empty=()=>new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
  if(!pbxServiceAuthorized(req))return new Response(null,{status:401});
  const body=await req.json().catch(()=>null);
  if(!body || !["claim","result"].includes(body.action))return new Response(null,{status:400});
  const rows=await prisma.appSetting.findMany({where:{key:{in:devices.map(slot)},updatedAt:{gte:new Date(Date.now()-60000)}},orderBy:{updatedAt:"asc"}});
  for(const row of rows){
    const job=row.value as Job;
    if(!job || !devices.includes(job.employee) || row.key!==slot(job.employee))continue;
    const where={id:row.id,updatedAt:row.updatedAt,value:{equals:row.value as Prisma.InputJsonValue}};
    const {id,employee,device,at}=job;
    if(body.action==="result"){
      if(body.id===id && job.state==="claimed" && ["started","busy","offline","refused"].includes(body.state)
        && (["201","202","602","604","605",""].includes(body.via) || (body.via==="204" && employee==="602" && device==="auto"))){
        await prisma.appSetting.updateMany({where,data:{value:{id,employee,device,at,state:body.state,via:body.via}}});
        return empty();
      }
      continue;
    }
    const now=Date.now();
    if(job.state!=="pending")continue;
    const ready=valid(job,now) && (job as Job & {mac?:string}).mac===createHmac("sha256",process.env.PBX_SERVICE_SECRET!)
      .update(JSON.stringify(["click-v1",employee,device,id,job.number,at])).digest("hex");
    const changed=await prisma.appSetting.updateMany({where,data:{value:{id,employee,device,at,state:ready?"claimed":"expired"}}});
    if(ready && changed.count===1)return Response.json(job,{headers:{"Cache-Control":"no-store"}});
  }
  return empty();
}
