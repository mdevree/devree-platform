import {auth} from "@/lib/auth";
import {prisma} from "@/lib/prisma";
import {pbxServiceAuthorized} from "@/lib/pbx/auth";
import {speechAccess} from "@/lib/pbx/spraakView";
import {eligibleVoiceRequest,parseVoiceMessage} from "@/lib/pbx/voiceMessage";

const headers={"Cache-Control":"private, no-store"};

export async function POST(req: Request) {
  if(!pbxServiceAuthorized(req)) return new Response(null,{status:401});
  const size=Number(req.headers.get("content-length"));
  if(!size || size>26000) return new Response(null,{status:413});
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json") return new Response(null,{status:415});
  const input=parseVoiceMessage(await req.json().catch(()=>null));
  if(!input) return new Response(null,{status:400});
  const {callId,...data}=input;
  try {
    const status=await prisma.$transaction(async tx=>{
      const row=await tx.pbxRequest.findUnique({where:{callId},select:{
        id:true,kind:true,recordingHash:true,recordingDeletedAt:true,
        task:{select:{status:true,completedAt:true}},
        voiceMessage:{select:{recordingHash:true,transcript:true,topic:true,opportunity:true,evidence:true}}
      }});
      if(!row || (!row.recordingHash && !row.recordingDeletedAt)) return 425;
      if(!eligibleVoiceRequest(row,data.recordingHash)) return 409;
      const previous=row.voiceMessage;
      if(previous) return Object.entries(data).every(([k,v])=>previous[k as keyof typeof previous]===v)?200:409;
      await tx.pbxVoiceMessage.create({data:{requestId:row.id,...data}});
      return 201;
    },{isolationLevel:"Serializable"});
    return Response.json({stored:status===201||status===200},{status,headers});
  } catch {
    return new Response(null,{status:503,headers});
  }
}

// Alleen openstaande taken. Geen nieuwe kans of tweede taak naast het terugbelverzoek.
export async function GET() {
  const id=(await auth())?.user?.id;
  if(!id) return new Response(null,{status:401,headers});
  if(!(await speechAccess(id,true)).shared) return new Response(null,{status:403,headers});
  const rows=await prisma.pbxVoiceMessage.findMany({
    where:{opportunity:{not:"geen"},request:{recordingDeletedAt:null,task:{status:{in:["open","bezig"]}}}},
    orderBy:{request:{receivedAt:"desc"}},
    select:{opportunity:true,request:{select:{id:true,receivedAt:true,taskId:true,task:{select:{
      assignee:{select:{name:true}},dueDate:true
    }}}}}
  });
  const seen=new Set<string>();
  const items=rows.flatMap(({request:r,opportunity})=>{
    if(!r.taskId || seen.has(r.taskId)) return [];
    seen.add(r.taskId);
    return [{id:r.id,opportunity,receivedAt:r.receivedAt,assigned:r.task?.assignee.name,due:r.task?.dueDate}];
  });
  return Response.json({items},{headers});
}
