import {test} from "node:test";
import assert from "node:assert/strict";
import type {Prisma} from "@prisma/client";
import {canDialRequest,callbackOwner,claimCallback,deskQueue,visibleCallbacks} from "./balie";

function setup(){
  process.env.WEBPHONE_USER_ID="m";
  process.env.WEBPHONE_DESK_USER_IDS="m,a,t";
  const people=[{id:"g",name:"Algemeen"},{id:"a",name:"Anja"},{id:"t",name:"Trudie"},{id:"m",name:"Melvin"}];
  const map={"602":"m","604":"a","605":"t"};
  const task={id:"test",assigneeId:"g",updatedAt:new Date(),status:"open"};
  const history:string[]=[],audit:string[]=[];
  const db={
    appSetting:{findUnique:async()=>({value:map})},
    user:{
      findFirst:async({where}:{where:{id:string}})=>people.find(p=>p.id===where.id),
      findMany:async({where}:{where:{id?:string;name?:string;active:boolean}})=>{
        assert.equal(where.active,true);
        return people.filter(p=>where.id?p.id===where.id:p.name===where.name);
      }
    },
    task:{
      findFirst:async({where}:{where:{assigneeId:string}})=>task.assigneeId===where.assigneeId?{...task}:null,
      updateMany:async({where,data}:{where:typeof task;data:{assigneeId:string}})=>{
        if(task.assigneeId!==where.assigneeId||+task.updatedAt!==+where.updatedAt||task.status!==where.status)return {count:0};
        task.assigneeId=data.assigneeId;return {count:1};
      }
    },
    taskHistory:{create:async({data}:{data:{actor:string}})=>history.push(data.actor)},
    officeChange:{create:async({data}:{data:{actor:string}})=>audit.push(data.actor)}
  } as unknown as Prisma.TransactionClient;
  return {db,map,task,history,audit,people};
}

test("Algemeen is standaard, expliciete keuze blijft leidend, geen stille terugval op Melvin",async()=>{
  const {db,people}=setup();
  assert.equal(await callbackOwner(db,null),"g");
  assert.equal(await callbackOwner(db,"t"),"t");
  assert.equal(await callbackOwner(db,"onbekend"),null);
  people.push({id:"g2",name:"Algemeen"});
  assert.equal(await callbackOwner(db,null),null);
  people.splice(0,people.length,{id:"m",name:"Melvin"});
  assert.equal(await callbackOwner(db,null),null);
});

test("Alleen 604 en 605 krijgen naast eigen verzoeken dezelfde algemene taak",async()=>{
  const {db,map,people}=setup();
  for(const id of ["a","t","m","ander"]){
    const where=visibleCallbacks(id,await deskQueue(db,id));
    assert.deepEqual(where.assigneeId,["a","t"].includes(id)?{in:[id,"g"]}:id);
    assert.deepEqual(where.pbxRequests,{some:{kind:{in:["callback","manual"]}}});
    assert.deepEqual(where.status,{in:["open","bezig","wacht_op_klant"]});
  }
  people.splice(1,1);
  assert.equal(await deskQueue(db,"a"),null);
  map["604"]="t";
  assert.equal(await deskQueue(db,"t"),null);
});

test("Gelijktijdig oppakken kent eenmaal toe en logt eenmaal. Verouderd of onbevoegd lukt niet",async()=>{
  const {db,task,history,audit}=setup();
  const version=task.updatedAt.toISOString();
  assert.equal(await claimCallback(db,"m",task.id,version),false);
  assert.equal(await claimCallback(db,"t",task.id,new Date(0).toISOString()),false);
  const claims=await Promise.all(["a","t"].map(id=>claimCallback(db,id,task.id,version)));
  assert.equal(claims.filter(Boolean).length,1);
  assert.equal(task.assigneeId,claims[0]?"a":"t");
  assert.equal(await claimCallback(db,"t",task.id,version),false);
  assert.deepEqual(history,[task.assigneeId]);assert.deepEqual(audit,history);
});

test("Een ander kan via het overzicht geen al opgepakt algemeen verzoek bellen",()=>{
  const task={assigneeId:"a",assignee:{name:"Anja"},status:"open"};
  const r={kind:"callback",callId:"pbx",task};
  assert.ok(canDialRequest(r,"a"));
  assert.ok(!canDialRequest(r,"t"));
  assert.ok(!canDialRequest({...r,task:{...task,assignee:{name:"Algemeen"}}},"a"));
  for(const callId of ["webtaal:tr:1","taalverzoek:2"]){
    assert.ok(!canDialRequest({...r,kind:"manual",callId},"t"));
  }
  assert.ok(canDialRequest({...r,kind:"manual",callId:"call:3"},"t"));
  assert.ok(canDialRequest({...r,task:null},"t"));
});
