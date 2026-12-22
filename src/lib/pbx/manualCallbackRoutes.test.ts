import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {Prisma} from "@prisma/client";

const load=createRequire(__filename);
function stub(path:string,value:unknown) {
  const resolved=load.resolve(path);
  load.cache[resolved]={id:resolved,filename:resolved,loaded:true,exports:value} as NodeJS.Module;
}
const call={id:"proef",direction:"inbound",callerNumber:"0101234567",timestamp:new Date(),reason:"completed"};
const ctx={params:Promise.resolve({id:call.id})};
const request=(data:object)=>new Request("https://example.test/telefonie",{method:"POST",
  headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
const form={assigneeId:"balie",phone:"+31101234567",note:"Voorbeeld",dueDate:"2099-12-22T09:00:00.000Z"};
const now=new Date();
const task={id:"t1",updatedAt:now,assigneeId:"balie",assignee:{name:"Balie"},status:"open",
  pbxRequests:[{id:"r1",kind:"manual",updatedAt:now}]};
let user:string|null="maker";
let stored=false,conflict=false,created=0,finished=0,history=0,audit=0;
const tx={
  user:{findFirst:async({where}:{where:{id:string}})=>["maker","balie"].includes(where.id)?{id:where.id}:null},
  call:{findFirst:async()=>call},
  task:{
    create:async({data}:{data:{creatorId:string;assigneeId:string}})=>{
      assert.equal(data.creatorId,"maker");assert.equal(data.assigneeId,"balie");return task;
    },
    count:async({where}:{where:{assigneeId:string}})=>where.assigneeId===task.assigneeId?1:0,
    findFirst:async({where}:{where:{assigneeId:string}})=>where.assigneeId===task.assigneeId?task:null,
    updateMany:async()=>{finished++;return {count:1};},
  },
  pbxRequest:{
    findUnique:async()=>stored?{task}:null,
    create:async({data}:{data:{callId:string;kind:string;taskId:string;consentAt?:Date}})=>{
      assert.equal(data.callId,"call:proef");assert.equal(data.taskId,"t1");assert.equal(data.kind,"manual");
      assert.equal(data.consentAt,undefined);stored=true;
      if(conflict)throw new Prisma.PrismaClientKnownRequestError("concurrent",{code:"P2002",clientVersion:"test"});
      created++;
    },
  },
  taskHistory:{create:async()=>{history++;}},
  officeChange:{create:async()=>{audit++;}},
};
stub("../auth",{auth:async()=>user?{user:{id:user}}:null});
stub("../prisma",{prisma:{...tx,$transaction:async(fn:(db:typeof tx)=>unknown)=>fn(tx)}});
const {POST}=load("../../app/api/calls/[id]/callback/route");
const personal=load("../../app/api/pbx/requests/personal/route");

test("Alleen ingelogd, actieve ontvanger en origineel nummer, één verzoek per gesprek",async()=>{
  user=null;
  assert.equal((await POST(request(form),ctx)).status,401);
  assert.equal((await personal.GET(request({}))).status,401);
  user="maker";
  assert.equal((await POST(request({...form,phone:"+31101234568"}),ctx)).status,409);
  assert.equal((await POST(request({...form,assigneeId:"inactief"}),ctx)).status,400);
  assert.equal((await POST(request(form),ctx)).status,201);
  assert.equal((await (await POST(request(form),ctx)).json()).existing,true);
  assert.equal(created,1);assert.equal(audit,1);
});
test("Gelijktijdige opslagconflicten geven het bestaande verzoek terug",async()=>{
  stored=false;conflict=true;
  const result=await POST(request(form),ctx);
  assert.equal(result.status,200);assert.equal((await result.json()).existing,true);
  assert.equal(created,1);
});
test("Alleen de ontvanger kan een ongewijzigd verzoek afronden, inclusief historie",async()=>{
  const data={id:"t1",updatedAt:now,requests:[{id:"r1",updatedAt:now}]};
  user="maker";
  assert.equal((await (await personal.GET(request({}))).json()).count,0);
  assert.equal((await personal.PATCH(request(data))).status,409);
  user="balie";
  assert.equal((await (await personal.GET(request({}))).json()).count,1);
  assert.equal((await personal.PATCH(request({...data,requests:[{id:"r1",updatedAt:new Date(0)}]}))).status,409);
  assert.equal(finished,0);
  assert.equal((await personal.PATCH(request(data))).status,200);
  assert.equal(finished,1);assert.equal(history,1);assert.equal(audit,2);
});
