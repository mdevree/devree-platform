import { saveCard } from "@/lib/profile/card";
import { afterPair } from "@/lib/pbx/afhandelen";
import { signedPrefix, lockSource } from "@/lib/pbx/spraakHerstel";
import { findPair, pairPrefix, endPrefix } from "@/lib/pbx/spraakPair";
import { prisma } from "@/lib/prisma";
import { approvedNote,digest } from "@/lib/pbx/spraak";
export const runtime="nodejs";

export async function POST(request:Request) {
  const size=Number(request.headers.get("content-length"));
  if(!Number.isInteger(size)||size<1||size>8192||request.headers.get("content-type")!=="application/json")
    return new Response(null,{status:400});
  const body=await request.text();
  const data=approvedNote(body,request.headers.get("x-spraak-signature")||"",process.env.PBX_SPRAAK_PUBLIC);
  if(!data)return new Response(null,{status:403});
  const id=process.env.WEBPHONE_USER_ID;
  if(!id || !(await prisma.user.findUnique({where:{id},select:{active:true}}))?.active)
    return new Response(null,{status:503});
  const {note,...call}=data;
  const destinationUser="pbx-owner-"+digest(id);
  const read=()=>prisma.call.findUnique({where:{id:call.id},include:{notes:{where:{id:note.id}}}});
  let row=await read();
  if(!row){
    try{
      // One atomic insert, never repair a deliberately removed note on retry.
      await prisma.call.create({data:{...call,destinationUser,notes:{create:note}}});
    }catch(error){
      if((error as {code?:string})?.code!=="P2002")return new Response(null,{status:503});
    }
    row=await read();
  }
  if(!row || row.destinationUser!==destinationUser || row.callId!==call.callId || row.notes[0]?.note!==note.note ||
     row.notes[0]?.createdBy!==note.createdBy || row.timestamp.getTime()!==call.timestamp.getTime() ||
     row.callerNumber!==call.callerNumber || row.destinationNumber!==call.destinationNumber ||
     row.direction!==call.direction || row.contactName!==call.contactName)
    return new Response(null,{status:409});
  // The signed ending time is compared with the Voys terminal webhook time.
  // Never move the private note into a shared record or trigger CRM workflows.
  const {end,test}=JSON.parse(body) as {end:number,test:boolean};
  if(!test && !note.note.startsWith("Deelgesprek") && !note.note.startsWith("Systeemproef")) {
    // Persist the signed end even if Voys is still missing. A retry of the
    // same signed note must never change this evidence.
    try {
      const source=await prisma.pbxEvent.upsert({
        where:{id:signedPrefix+call.id},update:{},
        create:{id:signedPrefix+call.id,callId:call.id,createdAt:new Date(end*1000)}
      });
      if(source.callId!==call.id || +source.createdAt!==end*1000)return new Response(null,{status:409});
    } catch { return new Response(null,{status:503}); }
    try {
      await prisma.$transaction(async tx=>{
        if(!await lockSource(tx,call.id,end*1000))throw Error("Ontbrekende bron");
        const t=call.timestamp.getTime();
        const others=await tx.call.findMany({
          where:{direction:call.direction,timestamp:{gte:new Date(t-90000),lte:new Date(t+90000)}},
          take:101,
        });
        const ends=await tx.pbxEvent.findMany({
          where:{id:{in:others.map(c=>endPrefix+c.id)}},select:{id:true,callId:true,createdAt:true}
        });
        const verifiedEnds=ends.filter(e=>e.id===endPrefix+e.callId);
        const id=others.length<=100 ? findPair(row,end*1000,others,verifiedEnds) : null;
        if(id && !(await tx.pbxEvent.findFirst({where:{callId:call.id,id:{startsWith:pairPrefix}}}))) {
          await tx.pbxEvent.create({data:{id:pairPrefix+id,callId:call.id}});
        }
      },{isolationLevel:"Serializable",maxWait:1500,timeout:3000});
    } catch (error) {
      // A duplicate or unavailable candidate leaves both calls individually accessible.
      if ((error as {code?:string})?.code!=="P2002") console.warn("PBX-koppeling overgeslagen");
    }
    await afterPair(prisma,call.id,id);
    const {kaart,peer}=JSON.parse(body);
    if(kaart) {
      try {
        await saveCard(prisma,call.id,call.timestamp,peer,note.note,kaart);
      } catch {
        console.warn("Persoonlijk aandachtspunt niet opgeslagen");
      }
    }
  }
  return Response.json({id:row.callId,noteId:row.notes[0].id,hash:digest(row.notes[0].note)},
    {headers:{"Cache-Control":"no-store"}});
}
