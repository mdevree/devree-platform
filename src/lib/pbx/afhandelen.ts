import type { Prisma, PrismaClient } from "@prisma/client";
import { logChange } from "../office/audit";
import { normalizePbxPhone } from "./core";
import { digest } from "./spraak";
import { findPair, pairPrefix, endPrefix } from "./spraakPair";
import { signedPrefix } from "./spraakHerstel";

export const selectTask = {
  id:true, status:true, completedAt:true, updatedAt:true, createdAt:true, manualAt:true,
  timerStartedAt:true, reviewGroup:true, assigneeId:true, contactId:true, projectId:true,
  pbxRequests:{select:{kind:true,callId:true,phone:true,receivedAt:true,createdAt:true,updatedAt:true,contactId:true}},
} as const;
type Task = Prisma.TaskGetPayload<{select:typeof selectTask}>;

export function eligible(tasks:Task[], owner:string, number:string, start:number, contact:number|null, project:string|null) {
  // Reject ambiguity even if the second callback belongs to someone else.
  if(tasks.length!==1)return null;
  const t=tasks[0];
  if(t.assigneeId!==owner || t.status!=="open" || t.completedAt || t.timerStartedAt || t.reviewGroup ||
     +t.updatedAt>=start || +t.createdAt>=start || (t.manualAt && +t.manualAt>=start) ||
     (t.projectId && project!==t.projectId) || !t.pbxRequests.length)return null;
  const people=new Set([contact,t.contactId,...t.pbxRequests.map(r=>r.contactId)].filter(x=>x!=null));
  if(people.size>1 || (people.size && contact==null) || !t.pbxRequests.every(r=>
    (r.kind==="callback" || (r.kind==="manual" && r.callId.startsWith("call:"))) &&
    !/^(?:test|webtaal|taal):/i.test(r.callId) && normalizePbxPhone(r.phone)===number &&
    +r.receivedAt<start && +r.createdAt<start && +r.updatedAt<start))return null;
  return t;
}

export async function finishCallback(tx:Prisma.TransactionClient, sourceId:string, owner:string) {
  if(!/^pbxspraak-[a-f0-9]{32}$/.test(sourceId) || !owner)return false;
  const key="callback/dialoog/v1/"+sourceId;
  if(await tx.pbxEvent.findUnique({where:{id:key}}))return false;
  const links=await tx.pbxEvent.findMany({where:{callId:sourceId,id:{startsWith:pairPrefix}},take:2});
  if(links.length!==1 || links[0].callId!==sourceId)return false;
  const providerId=links[0].id.slice(pairPrefix.length);
  const pbx=await tx.call.findUnique({where:{id:sourceId},include:{notes:{
    where:{id:sourceId+"-note",createdBy:"Umbrel · 201"},select:{note:true,createdAt:true,updatedAt:true}
  }}});
  const note=pbx?.notes[0];
  // Voys can report a completed call for a greeting or voicemail. Require the signed
  // two-party Codex result as well. Never put its content in the shared history.
  if(!pbx || pbx.destinationUser!=="pbx-owner-"+digest(owner) || !note ||
    +note.createdAt!==+note.updatedAt || !note.note.startsWith("Codex · rechtstreeks beluisterd\n") ||
    /voicemail|antwoordapparaat|geen (?:gesprek|gehoor|contact)|niet (?:gesproken|bereikt|te bereiken|doorverbonden)|verkeerd nummer|meerdere dossiers|(?:opnieuw|nogmaals|later) (?:terug)?bellen|(?:verbinding|gesprek) (?:werd )?verbroken|(?:receptie|telefonist|collega|medewerker|gesprekspartner)[^.\n]{0,60}(?:niet bereikbaar|niet aanwezig|afwezig|terugbelverzoek)|(?:vraagt|verzoekt) [^.\n]{0,35}(?:terug te bellen|teruggebeld te worden)/i.test(note.note))return false;
  const source=await tx.pbxEvent.findUnique({where:{id:signedPrefix+sourceId}});
  if(source?.callId!==sourceId)return false;
  const calls=await tx.call.findMany({where:{direction:pbx.direction,timestamp:{
    gte:new Date(+pbx.timestamp-90000),lte:new Date(+pbx.timestamp+90000)
  }},take:101});
  const provider=calls.find(c=>c.id===providerId);
  if(!provider || calls.length>100)return false;
  const ends=await tx.pbxEvent.findMany({where:{id:{in:calls.map(c=>endPrefix+c.id)}}});
  if(findPair(pbx,+source.createdAt,calls,ends.filter(e=>e.id===endPrefix+e.callId))!==providerId)return false;
  const number=normalizePbxPhone(pbx.direction==="outbound"?pbx.destinationNumber:pbx.callerNumber);
  if(!number || !/^\+31[1-9]\d{8}$/.test(number) || ["+31181611919","+31103076134"].includes(number))return false;
  const variants=[number,"0"+number.slice(3),"00"+number.slice(1),number.slice(1)];
  const tasks=await tx.task.findMany({where:{
    status:{in:["open","bezig","wacht_op_klant"]},pbxRequests:{some:{phone:{in:variants}}}
  },select:selectTask,take:2});
  const task=eligible(tasks,owner,number,Math.min(+provider.timestamp,+pbx.timestamp),provider.mauticContactId,provider.projectId);
  if(!task)return false;
  const explanation="Automatisch afgehandeld na een bevestigd telefoongesprek met hetzelfde nummer.";
  const changes={status:"afgerond",completedAt:source.createdAt};
  const result=await tx.task.updateMany({where:{
    id:task.id,status:"open",updatedAt:task.updatedAt,assigneeId:owner,timerStartedAt:null,completedAt:null
  },data:changes});
  if(result.count!==1)return false;
  await tx.pbxEvent.create({data:{id:key,callId:sourceId}});
  await tx.taskHistory.create({data:{taskId:task.id,previousStatus:task.status,nextStatus:changes.status,
    actor:"system",evidenceKey:key,explanation}});
  await logChange(tx,"taak",task.id,"system","afgehandeld na gesprek",task,{...task,...changes},key);
  return true;
}

// Keep note delivery and provider reconciliation independent of task processing.
export async function afterPair(db:PrismaClient, sourceId:string, owner:string) {
  for(let i=0;i<2;i++) {
    try {
      return await db.$transaction(tx=>finishCallback(tx,sourceId,owner),
        {isolationLevel:"Serializable",maxWait:1000,timeout:3000});
    } catch(error) {
      if(i===0 && (error as {code?:string})?.code==="P2034")continue;
      console.warn("Automatisch afhandelen terugbelverzoek niet bevestigd");
      return false;
    }
  }
  return false;
}
