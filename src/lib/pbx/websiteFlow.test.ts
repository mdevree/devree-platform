import {test} from "node:test";
import assert from "node:assert/strict";
import {newForm} from "./websiteCallback";
import {base} from "./taallink";

test("Website maakt alleen een interne taak met terugbelverzoek, ongeacht herhaling",async t=>{
 const old=process.env.PBX_SERVICE_SECRET;
 process.env.PBX_SERVICE_SECRET="z".repeat(40);
 const globals=globalThis as typeof globalThis & {prisma?:unknown};
 const original=globals.prisma;
 t.after(()=>{globals.prisma=original;if(old===undefined)delete process.env.PBX_SERVICE_SECRET;else process.env.PBX_SERVICE_SECRET=old});
 const events=new Map<string,{id:string;callId:string}>(),calls:Record<string,unknown>[]=[],tasks:unknown[]=[];
 let closed=false;
 const tx={
  pbxEvent:{
   findUnique:({where}:{where:{id:string}})=>events.get(where.id),
   findFirst:({where}:{where:{callId:string}})=>[...events.values()].find(e=>e.callId===where.callId),
   count:()=>0,create:({data}:{data:{id:string;callId:string}})=>events.set(data.id,data)
  },
  task:{create:({data}:{data:unknown})=>{tasks.push(data);return {id:"task"+tasks.length}}},
  pbxRequest:{
   findFirst:({where}:{where:{task?:unknown}})=>closed&&where.task?null:calls[0],
   create:({data}:{data:Record<string,unknown>})=>calls.push(data)
  }
 };
 globals.prisma={appSetting:{findUnique:()=>null},user:{findMany:({where}:{where:{name:string}})=>where.name==="Algemeen"?[{id:"general"}]:[]},
  $transaction:(fn:(q:typeof tx)=>unknown)=>fn(tx)};
 const {POST}=await import("../../app/api/public/taal/aanvraag/route");
 const fresh=()=>newForm(Date.now()-10000);
 const proof=fresh();
 async function run(change:object={},origin=base){
  const body=JSON.stringify({proof,lang:"pl",phone:"0610001234",website:"",...change});
  return (await POST(new Request(base+"/terugbellen/",{method:"POST",body,headers:{
   origin,"content-type":"application/json","content-length":String(Buffer.byteLength(body))
  }}))).status;
 }
 assert.equal(await run({},"https://example.org"),403);
 assert.equal(await run({website:"bot"}),400);
 assert.equal(await run({lang:"xyz"}),400);
 assert.equal(tasks.length,0);
 assert.equal(await run(),201);
 assert.equal(await run(),201);
 assert.equal(await run({lang:"tr"}),409);
 assert.equal(await run({phone:"0610001235"}),409);
 assert.equal(await run({proof:fresh()}),201);
 assert.equal(tasks.length,1);assert.equal(calls.length,1);
 assert.equal((tasks[0] as {assigneeId:string}).assigneeId,"general");
 assert.equal(calls[0].phone,"+31610001234");
 assert.equal(calls[0].kind,"manual");
 assert.equal(calls[0].contactId,undefined);
 assert.match(String(calls[0].notes),/Pools/);
 closed=true;
 assert.equal(await run({proof:fresh()}),201);
 assert.equal(tasks.length,2);assert.equal(calls.length,2);
});
