import {register205} from "@/lib/pbx/terugvraag";
import {valid205} from "@/lib/pbx/uit205";
import {prisma} from "@/lib/prisma";
import {pbxServiceAuthorized} from "@/lib/pbx/auth";
import {type Evidence, matches,outcome,prefix} from "@/lib/pbx/uitkomst";
export async function POST(req:Request){
  if(!pbxServiceAuthorized(req))return new Response(null,{status:401});
  const data=await req.json().catch(()=>null);
  if(!Array.isArray(data)||data.length>80)return new Response(null,{status:400});
  const outbound=data.filter(x=>x?.source==="205");
  const incoming=data.filter(x=>x?.source!=="205");
  if(!incoming.every(x=>x && /^[a-f0-9]{40}$/.test(x.key)
    && typeof x.key==="string" && typeof x.fingerprint==="string" && /^[a-f0-9]{64}$/.test(x.fingerprint)
    && ["+31103076134","+31181611919"].includes(x.line) && typeof x.connected==="boolean"
    && Number.isSafeInteger(x.at) && x.at<=Date.now() && x.at>Date.now()-8*86400000))return new Response(null,{status:400});
  const evidence:Evidence[]=incoming;
  const seen=new Set<string>(),accepted:string[]=[];
  for(const x of evidence){
    const rows=await prisma.call.findMany({where:{direction:"inbound",timestamp:{gte:new Date(x.at-2500),lte:new Date(x.at+2500)},NOT:{id:{startsWith:"pbxspraak-"}}},
      select:{id:true,timestamp:true,callerNumber:true,destinationNumber:true,status:true}});
    const candidates=rows.filter(c=>matches(x,c));
    if(candidates.length!==1 || candidates[0].status!=="ended")continue;
    const c=candidates[0];
    if(seen.has(c.id)||evidence.filter(other=>matches(other,c)).length!==1)continue;
    seen.add(c.id);
    const request=await prisma.pbxRequest.findUnique({where:{callId:x.key},select:{kind:true}});
    const id=prefix+c.id,callId=outcome(x.connected,request?.kind)+":"+x.key;
    // One stable result per provider row. A late menu event can refine a missed call.
    await prisma.pbxEvent.createMany({data:[{id,callId}],skipDuplicates:true});
    const old=await prisma.pbxEvent.findUnique({where:{id}});
    if(!old?.callId.endsWith(":"+x.key))continue;
    if(old.callId!==callId && old.callId.startsWith("no-answer:"))
      await prisma.pbxEvent.updateMany({where:{id,callId:old.callId},data:{callId}});
    accepted.push(x.key);
  }
  for(const x of outbound){
    if(!valid205(x,Date.now()))continue;
    try{if(await register205(prisma,x))accepted.push(x.key);}
    catch{console.warn("Uitkomst toestel 205 niet bevestigd");}
  }
  return Response.json({accepted},{headers:{"Cache-Control":"no-store"}});
}
