import type {Prisma} from "@prisma/client";
import {deskAllowed} from "./phone";
import {logChange} from "../office/audit";

type Db = Prisma.TransactionClient;
export const generalName = "Algemeen";
const active = ["open","bezig","wacht_op_klant"];

// The shared office user is the single assignee until somebody takes the task.
export async function callbackOwner(db:Db, configured:string|null) {
  const users=await db.user.findMany({
    where:{active:true,...(configured?{id:configured}:{name:generalName})},
    select:{id:true},take:2
  });
  return users.length===1 ? users[0].id : null;
}

export async function accounts(tx:Db) {
  const setting=await tx.appSetting.findUnique({where:{key:"pbx.click.users"},select:{value:true}});
  const map=setting?.value as Record<string,string>|null;
  if(!map || !process.env.WEBPHONE_USER_ID || map["602"]!==process.env.WEBPHONE_USER_ID ||
     new Set([map["602"],map["604"],map["605"]]).size!==3 ||
     ![map["604"],map["605"]].every(id=>typeof id==="string"&&deskAllowed(id,process.env.WEBPHONE_DESK_USER_IDS)))return null;
  return map;
}

export async function deskQueue(db:Db,person:string) {
  if(person===process.env.WEBPHONE_USER_ID || !deskAllowed(person,process.env.WEBPHONE_DESK_USER_IDS))return null;
  const map=await accounts(db);
  if(!map || ![map["604"],map["605"]].includes(person))return null;
  const [user,queue]=await Promise.all([
    db.user.findFirst({where:{id:person,active:true},select:{id:true}}),
    callbackOwner(db,null)
  ]);
  return user && queue && !Object.values(map).includes(queue) ? queue : null;
}

export function visibleCallbacks(person:string,queue:string|null):Prisma.TaskWhereInput {
  return {assigneeId:queue?{in:[person,queue]}:person,assignee:{active:true},status:{in:active},
    pbxRequests:{some:{kind:{in:["callback","manual"]}}}};
}

// CAS on both assignee and revision, with audit records in the same transaction.
export async function claimCallback(tx:Db,person:string,id:string,version:string) {
  const queue=await deskQueue(tx,person);
  if(!queue)return false;
  const task=await tx.task.findFirst({
    where:{id,...visibleCallbacks(queue,null),completedAt:null,timerStartedAt:null},
    select:{id:true,updatedAt:true,assigneeId:true,status:true,evidenceKey:true}
  });
  if(!task || task.updatedAt.toISOString()!==version)return false;
  const update=await tx.task.updateMany({
    where:{id,assigneeId:queue,updatedAt:task.updatedAt,status:task.status,completedAt:null,timerStartedAt:null},
    data:{assigneeId:person}
  });
  if(update.count!==1)return false;
  await tx.taskHistory.create({data:{taskId:id,actor:person,previousStatus:task.status,nextStatus:task.status,
    evidenceKey:task.evidenceKey,explanation:"Terugbelverzoek opgepakt vanuit Algemeen."}});
  await logChange(tx,"taak",id,person,"terugbelverzoek opgepakt",task,{...task,assigneeId:person});
  return true;
}

// Validate the current session on the server even when the caller's tab is stale.
export function canDialRequest(r:{kind:string;callId:string;task:{
  assigneeId:string;status:string;assignee:{name:string}
}|null}, person:string|undefined){
  if(!r.task || r.task.status==="afgerond")return true;
  if(r.task.assignee.name===generalName)return false;
  const automatic=r.kind==="callback" || /^(webtaal|taalverzoek):/.test(r.callId);
  return !automatic || r.task.assigneeId===person;
}
