import {auth} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {mauticFetch} from "@/lib/mautic";
import {withProfileLock} from "@/lib/contactProfileLock";
import {speechAccess} from "@/lib/pbx/spraakView";
import {requestedLanguage,intakeScope} from "@/lib/pbx/websiteCallback";
import {saveLanguage} from "@/lib/pbx/taalContact";

const reply=(status:number,error?:string)=>Response.json(error?{error}:{ok:true},{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
 const session=await auth();
 const userId=session?.user?.id;
 if(!userId||!(await speechAccess(userId,true)).shared)return reply(403,"Geen toegang");
 if(req.headers.get("origin")!=="https://kantoor.devreemakelaardij.nl"||req.headers.get("content-type")!=="application/json")return reply(403,"Onbekende herkomst");
 const {id}=await params;
 const body=await req.json().catch(()=>null);
 if(body?.confirmed!==true)return reply(400,"Controleer eerst de relatie en de taal.");
 const row=await prisma.pbxRequest.findUnique({where:{id}});
 const lang=row&&requestedLanguage(row.callId), number=row?.phone;
 if(!row||row.kind!=="manual"||!number||!lang||!row.taskId)return reply(404,"Geen verzoek via de website.");
 const key="webtaal-saved:"+id;
 try{
  return await withProfileLock(intakeScope("save",number),async()=>{
   if(await prisma.pbxEvent.findUnique({where:{id:key}}))return reply(200);
   const current=await prisma.pbxRequest.findUniqueOrThrow({where:{id}});
   if(current.contactId!==body.contactId||current.phone!==number||current.callId!==row.callId)return reply(409,"Koppeling gewijzigd. Vernieuw eerst.");
   const card=await saveLanguage(async(path,method="GET",data)=>{
    const res=await mauticFetch("/api/contacts"+path,{method,signal:AbortSignal.timeout(6000),redirect:"error",cache:"no-store",
     ...(data?{body:JSON.stringify(data)}:{})});
    if(!res.ok)throw Error("mautic");
    return res.json();
   },number,lang,current.contactId,async()=>{
    // Reserve creation before network I/O. A retry may pick up the verified new contact.
    await prisma.pbxEvent.create({data:{id:intakeScope("create",number),callId:row.callId}});
   });
   await prisma.$transaction(async tx=>{
    const changed=await tx.pbxRequest.updateMany({where:{id,phone:number,contactId:current.contactId},
     data:{contactId:card.id,contactName:card.name||null,contactCheckedAt:new Date()}});
    if(!changed.count)throw Error("mismatch");
    await tx.pbxEvent.create({data:{id:key,callId:"contact:"+card.id+":"+lang+":"+userId}});
   });
   return reply(200);
  });
 }catch(e){
  const m=e instanceof Error?e.message:"";
  if(m==="multiple")return reply(409,"Meerdere relaties. Koppel eerst de juiste contactkaart en sla daarna de taal op.");
  if(m==="mismatch")return reply(409,"Controleer het nummer en de contactkaart in Mautic.");
  return reply(503,"Opslag niet bevestigd. Controleer de contactkaart in Mautic. Het verzoek blijft bewaard.");
 }
}
