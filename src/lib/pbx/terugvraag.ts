import {match205,type Evidence205} from "./uit205";
import type { Call, Prisma } from "@prisma/client";
import { eligible, selectTask } from "./afhandelen";
import { normalizePbxPhone } from "./core";
import { deskAllowed } from "./phone";
import { digest } from "./spraak";
import { endPrefix } from "./spraakPair";
import { target } from "./terugbellen";
import { logChange } from "../office/audit";

type Db = Prisma.TransactionClient;
type Staff = "604" | "605";
type Tasks = Parameters<typeof eligible>[0];
const period = 48*3600000;
const prefix = (id:string) => "terugvraag/1/"+digest(id).slice(0,32)+"/";
const answer = (id:string) => "terugantwoord/1/"+digest(id);

// Only the authenticated Voys end event identifies the employee. Never trust a display name.
export function staffCaller(raw:unknown) {
  if(!raw || typeof raw!=="object")return null;
  const c=raw as Record<string,unknown>;
  if(!Array.isArray(c.user_numbers)||c.user_numbers.length!==1||
     !Array.isArray(c.user_emails)||c.user_emails.length!==1||typeof c.user_emails[0]!=="string")return null;
  const ext=c.user_numbers[0];
  if(!((ext==="604" && c.account_number==="203")||(ext==="605" && c.account_number==="204")))return null;
  return {ext:ext as Staff,email:c.user_emails[0].toLowerCase()};
}

async function accounts(tx:Db) {
  const setting=await tx.appSetting.findUnique({where:{key:"pbx.click.users"},select:{value:true}});
  const map=setting?.value as Record<string,string>|null;
  if(!map || !process.env.WEBPHONE_USER_ID || map["602"]!==process.env.WEBPHONE_USER_ID ||
     new Set([map["602"],map["604"],map["605"]]).size!==3 ||
     ![map["604"],map["605"]].every(id=>typeof id==="string"&&deskAllowed(id,process.env.WEBPHONE_DESK_USER_IDS)))return null;
  return map;
}

export function matchRequest(tasks:Tasks,owner:string,call:Call) {
  const num=normalizePbxPhone(call.destinationNumber);
  if(!num || !target(num) || !call.mauticContactId || call.direction!=="outbound" ||
     call.status!=="ended" || !["answered","completed"].includes(call.reason||"") ||
     call.id.startsWith("pbxspraak-") || normalizePbxPhone(call.callerNumber)!=="+31181611919")return null;
  const task=eligible(tasks,owner,num,+call.timestamp,call.mauticContactId,call.projectId);
  if(!task || task.pbxRequests.length!==1 || task.pbxRequests[0].contactId!==call.mauticContactId)return null;
  return {task,num};
}

async function candidate(tx:Db,owner:string,person:string,call:Call) {
  const number=normalizePbxPhone(call.destinationNumber);
  if(!number || !target(number) || !call.mauticContactId)return null;
  const variants=[number,"0"+number.slice(3),"00"+number.slice(1),number.slice(1)];
  const tasks=await tx.task.findMany({where:{status:{in:["open","bezig","wacht_op_klant"]},
    pbxRequests:{some:{phone:{in:variants}}}},select:selectTask,take:2});
  return matchRequest(tasks,tasks[0]?.assigneeId===person?person:owner,call);
}
function marker(person:string,call:Call,route:string,m:NonNullable<ReturnType<typeof matchRequest>>){
  return prefix(person)+route+"/"+digest(JSON.stringify([person,route,call.id,call.mauticContactId,m.num,m.task.id,m.task.assigneeId,
    m.task.updatedAt,m.task.pbxRequests[0].updatedAt,m.task.pbxRequests[0].callId]));
}
async function linked205(tx:Db,id:string){
  return (await tx.appSetting.findUnique({where:{key:"pbx.groundwire.205"},select:{value:true}}))?.value===id;
}
export async function register205(tx:Db,e:Evidence205){
  const call=await match205(tx,e);
  if(!call)return false;
  return registerQuestion(tx,call,"604",e);
}
export async function registerQuestion(tx:Db,call:Call,ext:Staff,proof:string|Evidence205) {
  const map=await accounts(tx);
  if(!map)return false;
  const person=map[ext];
  const user=await tx.user.findUnique({where:{id:person},select:{active:true,email:true}});
  if(!user?.active)return false;
  if(typeof proof==="string" ? (!proof || proof!==user.email.toLowerCase()) :
    (ext!=="604" || !await linked205(tx,person)))return false;
  const end=await tx.pbxEvent.findUnique({where:{id:endPrefix+call.id}});
  if(!end || end.callId!==call.id || +end.createdAt<+call.timestamp || +end.createdAt<Date.now()-period)return false;
  const route=typeof proof==="string"?ext:["205",proof.at,proof.end].join(".");
  const m=await candidate(tx,map["602"],person,typeof proof==="string"?call:{...call,timestamp:new Date(Math.min(+call.timestamp,proof.at))});
  if(m)await tx.pbxEvent.createMany({data:[{id:marker(person,call,route,m),callId:call.id,createdAt:end.createdAt}],skipDuplicates:true});
  return true;
}

export async function pending(tx:Db,person:string) {
  if(!deskAllowed(person,process.env.WEBPHONE_DESK_USER_IDS)||person===process.env.WEBPHONE_USER_ID)return null;
  const events=await tx.pbxEvent.findMany({where:{id:{startsWith:prefix(person)},createdAt:{gte:new Date(Date.now()-period)}},
    orderBy:[{createdAt:"desc"},{id:"desc"}],take:30});
  if(!events.length)return null;
  const map=await accounts(tx);
  if(!map || ![map["604"],map["605"]].includes(person) ||
    !await tx.user.count({where:{id:person,active:true}}))return null;
  const handled=new Set((await tx.pbxEvent.findMany({where:{id:{in:events.map(e=>answer(e.id))}},select:{id:true}})).map(e=>e.id));
  const calls=await tx.call.findMany({where:{id:{in:events.map(e=>e.callId)}}});
  const seen=new Set<string>();
  for(const event of events){
    const call=calls.find(c=>c.id===event.callId);
    if(!call)continue;
    const number=normalizePbxPhone(call.destinationNumber);
    if(!number||seen.has(number))continue;
    seen.add(number);
    if(handled.has(answer(event.id)))continue;
    const route=event.id.slice(prefix(person).length).split("/")[0];
    let when=call.timestamp;
    if(/^205[.]\d{13}[.]\d{13}$/.test(route)){
      if(map["604"]!==person || !await linked205(tx,person))continue;
      const [,at,end]=route.split(".").map(Number);
      const key=digest(event.id).slice(0,40);
      const match=await match205(tx,{source:"205",key,at,end,fingerprint:digest(key+number)});
      if(!match || match.id!==call.id)continue;
      when=new Date(Math.min(+when,at));
    }else if(!["604","605"].includes(route)||map[route]!==person)continue;
    const m=await candidate(tx,map["602"],person,{...call,timestamp:when});
    if(!m || marker(person,call,route,m)!==event.id)continue;
    return {event,task:m.task,number,contact:call.mauticContactId,
      view:{token:digest(event.id),name:call.contactName,phone:number,called:call.timestamp,requested:m.task.pbxRequests[0].receivedAt}};
  }
  return null;
}

export async function confirm(tx:Db,person:string,token:string,done:boolean){
  const q=await pending(tx,person);
  if(!q||q.view.token!==token)return false;
  const t=q.task;
  const now=new Date();
  const changes=done?{status:"afgerond",manualAt:now,completedAt:now}:null;
  if(changes){
    const updated=await tx.task.updateMany({where:{id:t.id,status:"open",assigneeId:t.assigneeId,
      updatedAt:t.updatedAt,completedAt:null,timerStartedAt:null},data:changes});
    if(updated.count!==1)return false;
  }
  const key=answer(q.event.id);
  await tx.pbxEvent.create({data:{id:key,callId:q.event.callId}});
  await tx.taskHistory.create({data:{taskId:t.id,actor:person,evidenceKey:key,previousStatus:t.status,
    nextStatus:changes?.status??t.status,explanation:done?"Na eigen oproep bevestigd als afgehandeld.":"Na eigen oproep aangegeven dat terugbellen nog nodig is."}});
  if(changes)await logChange(tx,"taak",t.id,person,"terugbellen bevestigd",t,{...t,...changes},key);
  return true;
}
