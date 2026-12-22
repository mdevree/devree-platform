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
    try {
      const t=call.timestamp.getTime();
      const others=await prisma.call.findMany({
        where:{direction:call.direction,timestamp:{gte:new Date(t-90000),lte:new Date(t+90000)}},
        take:101,
      });
      const ends=await prisma.pbxEvent.findMany({
        where:{id:{in:others.map(c=>endPrefix+c.id)}},select:{callId:true,createdAt:true}
      });
      const id=others.length<=100 ? findPair(row,end*1000,others,ends) : null;
      if(id && !(await prisma.pbxEvent.findFirst({where:{callId:call.id,id:{startsWith:pairPrefix}}}))) {
        await prisma.pbxEvent.create({data:{id:pairPrefix+id,callId:call.id}});
      }
    } catch (error) {
      // A duplicate or unavailable candidate leaves both calls individually accessible.
      if ((error as {code?:string})?.code!=="P2002") console.warn("PBX-koppeling overgeslagen");
    }
  }
  return Response.json({id:row.callId,noteId:row.notes[0].id,hash:digest(row.notes[0].note)},
    {headers:{"Cache-Control":"no-store"}});
}
