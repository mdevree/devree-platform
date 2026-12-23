import {prisma} from "@/lib/prisma";
import {sendWhatsAppMessage} from "@/lib/whatsapp";
import {approved,bucket,claimId,jsonBody,seal,url} from "@/lib/pbx/taallink";

const reply=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 try{
  const body=await jsonBody(req);
  if(!approved(body,req.headers.get("x-dv-taal")||"",Math.floor(Date.now()/1000)))return reply(403);
  const {id,phone}=body;
  const env=process.env;
  if(env.PBX_SEND_MODE!=="live"||env.WHATSAPP_PROVIDER!=="waha"||!env.WAHA_API_URL||!env.WAHA_API_KEY||
    env.WAHA_API_URL.replace(/\/$/,"")===env.WAHA_PERSONAL_API_URL?.replace(/\/$/,""))return reply(503);
  const health=await fetch(env.WAHA_API_URL.replace(/\/$/,"")+"/api/sessions/"+encodeURIComponent(env.WAHA_SESSION||"default"),
    {headers:{"X-Api-Key":env.WAHA_API_KEY},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2200)});
  if(!health.ok||(await health.json()).status!=="WORKING")return reply(503);
  const at=Math.floor(Date.now()/1000);
  const limit="linklimiet:"+bucket(phone);
  const ok=await prisma.$transaction(async tx=>{
    const last=await tx.pbxEvent.findFirst({where:{callId:limit,createdAt:{gte:new Date(Date.now()-1800000)}}});
    if(last)return false;
    await tx.pbxEvent.create({data:{id:claimId(id),callId:limit}});
    return true;
  },{isolationLevel:"Serializable"});
  if(!ok)return reply(429);
  // Claim is final even after a timeout. No retries by the regular PBX outbox.
  const link=url+"#"+seal({id,phone,at});
  const bodyText="De Vree Makelaardij · Kies uw taal om een terugbelverzoek te doen. De link is 30 minuten geldig.\nChoose your language and confirm your callback request within 30 minutes.\n"+link;
  const sent=await sendWhatsAppMessage(phone.slice(1)+"@s.whatsapp.net",bodyText);
  if(!sent)return reply(502);
  await prisma.pbxEvent.create({data:{id:"taalverzonden:"+id,callId:claimId(id)}});
  return reply(204);
 }catch{return reply(503)}
}
