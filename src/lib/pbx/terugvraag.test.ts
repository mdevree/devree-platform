import {test} from "node:test";
import assert from "node:assert/strict";
import type {Call, Prisma} from "@prisma/client";
import {register205,registerQuestion,confirm,matchRequest,staffCaller,pending} from "./terugvraag";
import {valid205} from "./uit205";
import {endPrefix} from "./spraakPair";
import {digest} from "./spraak";

const now=Date.now(),before=new Date(now-300000),start=new Date(now-100000),end=new Date(now-30000);
const phone="+31610000000";
const request={kind:"callback",callId:"menu",phone,receivedAt:before,createdAt:before,updatedAt:before,contactId:5};
const task={id:"t",assigneeId:"m",status:"open",completedAt:null,manualAt:null,updatedAt:before,createdAt:before,
  timerStartedAt:null,reviewGroup:null,contactId:null,projectId:null,pbxRequests:[request]};
const call={id:"c",direction:"outbound",callerNumber:"0181611919",destinationNumber:"0610000000",reason:"completed",
  status:"ended",mauticContactId:5,projectId:null,timestamp:start} as Call;
test("Alleen een eigen eenduidig Voys-account",()=>{
  const caller={user_numbers:["604"],account_number:"203",user_emails:["a@example.invalid"]};
  assert.equal(staffCaller(caller)?.ext,"604");
  assert.equal(staffCaller({...caller,user_numbers:["605"],account_number:"204"})?.ext,"605");
  for(const part of [{user_numbers:["605"]},{account_number:"404"},{user_numbers:["604","605"]},{user_emails:[]}])
    assert.equal(staffCaller({...caller,...part}),null);
});
test("Uitsluitend één eerder open verzoek, zelfde relatie en nummer",()=>{
  assert.ok(matchRequest([task],"m",call));
  for(const tasks of [[],[task,task],[{...task,updatedAt:end}],[{...task,assigneeId:"a"}],
      [{...task,pbxRequests:[request,request]}],[{...task,status:"afgerond"}]])
    assert.equal(matchRequest(tasks,"m",call),null);
  for(const patch of [{contactId:null},{contactId:6},{phone:"0611111111"},{kind:"viewing"},{callId:"taal:x"}])
    assert.equal(matchRequest([{...task,pbxRequests:[{...request,...patch}]}],"m",call),null);
  for(const patch of [{status:"ringing"},{direction:"inbound"},{reason:"busy"},{mauticContactId:null}])
    assert.equal(matchRequest([task],"m",{...call,...patch}),null);
});

function db(){
  process.env.WEBPHONE_USER_ID="m";process.env.WEBPHONE_DESK_USER_IDS="m,a,t";
  type E={id:string;callId:string;createdAt:Date};
  const events:E[]=[{id:endPrefix+"c",callId:"c",createdAt:end}];
  const history:unknown[]=[],audit:unknown[]=[];
  const tasks=[{...task}];
  const calls=[call];
  const tx={appSetting:{findUnique:async({where}:{where:{key:string}})=>({value:where.key==="pbx.groundwire.205"?"a":{"602":"m","604":"a","605":"t"}})},
    user:{findUnique:async()=>({active:true,email:"a@example.invalid"}),count:async()=>1},
    pbxEvent:{
      findUnique:async({where}:{where:{id:string}})=>events.find(e=>e.id===where.id),
      findMany:async({where}:{where:{id:{startsWith?:string;in?:string[]}}})=>events.filter(e=>
        where.id.startsWith ? e.id.startsWith(where.id.startsWith):where.id.in?.includes(e.id)).sort((a,b)=>+b.createdAt-+a.createdAt),
      createMany:async({data}:{data:E[]})=>events.push(...data.filter(n=>!events.some(e=>e.id===n.id))),
      create:async({data}:{data:E})=>events.push(data)
    },call:{findMany:async()=>calls},task:{findMany:async()=>tasks,updateMany:async()=>{tasks[0].status="afgerond";return {count:1};}},
    taskHistory:{create:async({data}:{data:unknown})=>history.push(data)},
    officeChange:{create:async({data}:{data:unknown})=>audit.push(data)}} as unknown as Prisma.TransactionClient;
  return {tx,history,audit,events,tasks,calls};
}
test("Alleen beller, twee oproepen geven één vraag en nog terugbellen laat de taak open",async()=>{
  const {tx,history,tasks,events,calls}=db();
  await registerQuestion(tx,call,"604","ander@example.invalid");
  assert.equal(await pending(tx,"a"),null);
  await registerQuestion(tx,call,"604","a@example.invalid");
  const old=await pending(tx,"a");
  assert.ok(old);
  const next={...call,id:"c2",timestamp:new Date(now-15000)};
  calls.push(next);events.push({id:endPrefix+"c2",callId:"c2",createdAt:new Date(now-1000)});
  await registerQuestion(tx,next,"604","a@example.invalid");
  assert.equal(await pending(tx,"t"),null);
  assert.equal(await confirm(tx,"a",old.view.token,true),false);
  const q=await pending(tx,"a");
  assert.equal(q?.event.callId,"c2");
  assert.ok(await confirm(tx,"a",q!.view.token,false));
  assert.equal(tasks[0].status,"open");assert.equal(history.length,1);
  assert.equal(await pending(tx,"a"),null);
});
test("Gelijktijdige collega of eigenaar heeft al afgerond",async()=>{
  const {tx,history,tasks}=db();
  await registerQuestion(tx,call,"604","a@example.invalid");
  const q=await pending(tx,"a");
  tasks[0].status="afgerond";
  assert.equal(await confirm(tx,"a",q!.view.token,true),false);
  assert.equal(history.length,0);
});
test("205 vereist juiste trunk, nummer, eindtijd en één gesprek. Eén bevestiging met actor en wijzigingslog",async()=>{
  const {tx,events,calls,history,audit}=db();
  const e={source:"205" as const,key:"a".repeat(40),at:+start,end:+end,fingerprint:digest("a".repeat(40)+phone)};
  assert.ok(valid205(e,now));assert.ok(!valid205({...e,end:now+50},now));
  assert.equal(await register205(tx,e),false);
  events.push({id:"trunk404/c",callId:"c",createdAt:end});
  assert.equal(await register205(tx,{...e,end:+end+5000}),false);
  assert.equal(await register205(tx,{...e,fingerprint:"b".repeat(64)}),false);
  calls.push({...call,id:"c2"});assert.equal(await register205(tx,e),false);calls.pop();
  assert.ok(await register205(tx,e));
  const q=await pending(tx,"a");
  assert.ok(q);
  calls.push({...call,id:"later"});
  assert.ok(!await confirm(tx,"a",q.view.token,true));
  calls.pop();
  assert.ok(await confirm(tx,"a",q.view.token,true));
  assert.ok(!await confirm(tx,"a",q.view.token,true));
  assert.equal(history.length,1);assert.equal(audit.length,1);
  assert.equal((history[0] as {actor:string}).actor,"a");
});

test("Eigen taak ook toegestaan, geen rechten op de taak van de andere collega",async()=>{
  const {tx,tasks}=db();
  tasks[0].assigneeId="t";
  await registerQuestion(tx,call,"604","a@example.invalid");
  assert.equal(await pending(tx,"a"),null);
  tasks[0].assigneeId="a";
  await registerQuestion(tx,call,"604","a@example.invalid");
  const q=await pending(tx,"a");
  assert.ok(q);
  tasks[0].assigneeId="m";
  assert.ok(!await confirm(tx,"a",q.view.token,true));
});

test("Een eigen Voys-gesprek kan een algemeen verzoek bevestigen tot iemand anders het oppakt",async()=>{
  const {tx,tasks}=db();
  Object.assign(tasks[0],{assigneeId:"g",assignee:{name:"Algemeen"}});
  await registerQuestion(tx,call,"604","a@example.invalid");
  const q=await pending(tx,"a");
  assert.ok(q);
  Object.assign(tasks[0],{assigneeId:"t",assignee:{name:"Trudie"}});
  assert.equal(await confirm(tx,"a",q.view.token,true),false);
});
