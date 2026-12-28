import {test} from "node:test";
import assert from "node:assert/strict";
import type {Prisma} from "@prisma/client";
import {digest} from "./spraak";
import {signedPrefix} from "./spraakHerstel";
import {pairPrefix,endPrefix} from "./spraakPair";
import {eligible,finishCallback} from "./afhandelen";

const owner="medewerker", number="+31600000000", start=Date.UTC(2026,11,28,11);
const before=new Date(start-60000), after=new Date(start+120000);
const request={kind:"callback",callId:"menu",phone:number,receivedAt:before,createdAt:before,updatedAt:before,contactId:5};
const task={id:"taak",assigneeId:owner,status:"open",completedAt:null,manualAt:null,updatedAt:before,createdAt:before,
  timerStartedAt:null,reviewGroup:null,contactId:null,projectId:null,pbxRequests:[request]};
test("Alleen één eerdere open taak van dezelfde medewerker en relatie",()=>{
  type T=Parameters<typeof eligible>[0][number];
  const ok=(...tasks:T[])=>eligible(tasks,owner,number,start,5,null);
  assert.equal(ok(task),task);
  assert.ok(ok({...task,manualAt:before,pbxRequests:[{...request,kind:"manual",callId:"call:abc"}]}));
  assert.equal(ok(task,task),null);
  for(const delta of [{assigneeId:"ander"},{updatedAt:after},{createdAt:after},{timerStartedAt:before},
    {status:"bezig"},{status:"wacht_op_klant"},{status:"afgerond"},{manualAt:after},{contactId:6},{projectId:"ander"}])
    assert.equal(ok({...task,...delta}),null);
  for(const delta of [{receivedAt:after},{createdAt:after},{updatedAt:after},{kind:"manual",callId:"webtaal:abc"},
    {phone:null},{phone:"0612345678"},{contactId:6},{callId:"test:probe"}])
    assert.equal(ok({...task,pbxRequests:[request,{...request,...delta}]}),null);
  assert.equal(eligible([task],owner,number,start,null,null),null);
});

const id="pbxspraak-"+"a".repeat(32);
const text="Codex · rechtstreeks beluisterd\nDe partijen hebben de keuring besproken.";
function example(options:{inbound?:boolean;note?:string;other?:boolean;missing?:boolean;busy?:boolean;stale?:boolean;short?:boolean}={}) {
  const incoming=options.inbound;
  const pbx={id,callId:id,reason:"pbx-201",status:"ended",direction:incoming?"inbound":"outbound",
    timestamp:new Date(start),updatedAt:after,destinationUser:"pbx-owner-"+digest(owner),
    callerNumber:incoming?number:"201",destinationNumber:incoming?"201":number,
    notes:[{note:options.note??text,createdAt:after,updatedAt:after}]};
  const v={...pbx,id:"provider",callId:"external",reason:options.busy?"busy":"completed",
    callerNumber:incoming?"0600000000":"0181611919",destinationNumber:incoming?"0181611919":"0600000000",
    mauticContactId:5,projectId:null};
  const writes:string[]=[];
  const end=options.short?new Date(start+6000):after;
  const tx={
    pbxEvent:{
      findUnique:async({where}:{where:{id:string}})=>where.id===signedPrefix+id?{callId:id,createdAt:end}:writes.includes("bewijs")?{}:null,
      findMany:async({where}:{where:{callId?:string}})=>where.callId?
        options.missing?[]:[{callId:id,id:pairPrefix+v.id}]:[{id:endPrefix+v.id,callId:v.id,createdAt:end}],
      create:async()=>writes.push("bewijs")
    },
    call:{findUnique:async()=>pbx,findMany:async()=>options.other?[pbx,v,{...v,id:"other"}]:[pbx,v]},
    task:{findMany:async()=>[task],updateMany:async({data}:{data:{status:string;completedAt:Date}})=>{
      if(options.stale)return {count:0};
      assert.deepEqual(data,{status:"afgerond",completedAt:after});writes.push("taak");return {count:1};
    }},
    taskHistory:{create:async()=>writes.push("historie")},
    officeChange:{create:async(data:unknown)=>{assert.ok(!JSON.stringify(data).includes("keuring"));writes.push("log");}}
  } as unknown as Prisma.TransactionClient;
  return {tx,writes};
}
test("Beide richtingen, PBX en Voys gekoppeld, één afsluiting met historie",async()=>{
  for(const inbound of [false,true]){
    const {tx,writes}=example({inbound});
    assert.ok(await finishCallback(tx,id,owner));
    assert.equal(await finishCallback(tx,id,owner),false);
    assert.deepEqual(writes,["taak","bewijs","historie","log"]);
  }
});
test("Geen afsluiting bij onvoldoende bewijs of gelijktijdige wijziging",async()=>{
  for(const options of [{missing:true},{other:true},{busy:true},{stale:true},{short:true},{note:"Begroeting"},
    {note:text+" Voicemail."},{note:text+" De receptie zegt dat de medewerker afwezig is."},
    {note:text+" Er moet later teruggebeld worden, de persoon is niet bereikt."}]){
    const {tx,writes}=example(options);
    assert.equal(await finishCallback(tx,id,owner),false);
    assert.deepEqual(writes,[]);
  }
});
