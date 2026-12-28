import { afterPair } from "@/lib/pbx/afhandelen";
import { prisma } from "@/lib/prisma";
import { digest } from "@/lib/pbx/spraak";
import { reconcile, validRequest, waiting } from "@/lib/pbx/spraakHerstel";

export const runtime="nodejs";

export async function POST(request:Request) {
  const size=Number(request.headers.get("content-length"));
  if(!Number.isInteger(size)||size<1||size>8192||request.headers.get("content-type")!=="application/json")
    return new Response(null,{status:400});
  const now=Date.now();
  const evidence=validRequest(await request.text(),request.headers.get("x-spraak-herstel")||"",process.env.N8N_WEBHOOK_SECRET,now);
  if(!evidence)return new Response(null,{status:403});
  const id=process.env.WEBPHONE_USER_ID;
  if(!id)return new Response(null,{status:503});
  try {
    const pending=await waiting(prisma,now);
    if(!evidence.length)return Response.json({ends:pending.map(s=>+s.createdAt)});
    if(!(await prisma.user.findUnique({where:{id},select:{active:true}}))?.active)
      return new Response(null,{status:503});
    const owner="pbx-owner-"+digest(id);
    let repaired=0;
    for(const s of pending.filter(s=>evidence.some(e=>Math.abs(e.end-+s.createdAt)<=4000)).slice(0,32)) {
      if(await prisma.$transaction(tx=>reconcile(tx,s,owner,evidence),
        {isolationLevel:"Serializable",maxWait:1500,timeout:3000})){
        repaired++;
        await afterPair(prisma,s.callId,id);
      }
    }
    return Response.json({repaired});
  } catch {
    return new Response(null,{status:503});
  }
}
