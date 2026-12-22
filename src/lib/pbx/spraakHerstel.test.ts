import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import type {Prisma} from "@prisma/client";
import {digest} from "./spraak";
import {signedPrefix,validRequest,plan,reconcile,waiting} from "./spraakHerstel";
import {endPrefix,pairPrefix,pairedRows} from "./spraakPair";

const at=Date.UTC(2026,11,22,13,57,22), end=at+203000, id="pbxspraak-"+"a".repeat(32);
const p={id,points:0,callId:id,timestamp:new Date(at),updatedAt:new Date(end+120000),status:"ended",reason:"pbx-201",
  direction:"outbound",callerNumber:"201",destinationNumber:"+31600000000",destinationUser:"owner",contactName:"PBX 201 · eigen centrale"};
const v={...p,id:"v1",callId:"voystest",timestamp:new Date(at+744),updatedAt:new Date(at+1700),
  status:"in-progress",reason:null as string|null,callerNumber:"+31181611919",contactName:null,destinationUser:null};
const e={ref:digest(v.callId),parties:digest([v.direction,v.callerNumber,v.destinationNumber].join("|")),first:at+744,end:end+1275,reason:"completed"};
const source={id:signedPrefix+p.id,callId:p.id,createdAt:new Date(end)};
test("Alleen een recente ondertekende aanvraag met beide tijdstippen",()=>{
  const secret="fictief-geheim-alleen-voor-test", now=end+60000;
  const key=createHmac("sha256",secret).update("devree/spraak-herstel/v1").digest();
  const raw=JSON.stringify({sent:now,rows:[e]});
  const sign=(raw:string)=>createHmac("sha256",key).update(raw).digest("hex");
  assert.deepEqual(validRequest(raw,sign(raw),secret,now),[e]);
  assert.equal(validRequest(raw,sign(raw),undefined,now),null);
  assert.equal(validRequest(raw+" ",sign(raw),secret,now),null);
  assert.equal(validRequest(raw,sign(raw),secret,now+31000),null);
  for(const change of [{first:end+6000},{reason:"missed"},{parties:"ongeldig"},{end:now-43200000}]) {
    const bad=JSON.stringify({sent:now,rows:[{...e,...change}]});
    assert.equal(validRequest(bad,sign(bad),secret,now),null);
  }
});
test("Geen herstel op alleen een telefoonnummer of bij twijfel over eigenaar, tijd of partij",()=>{
  assert.equal(plan(p,"owner",end,[p,v],[e])?.proposed.status,"ended");
  for(const bad of [{ref:digest("ander")},{parties:digest("ander")},{end:end+5000}])
    assert.equal(plan(p,"owner",end,[p,v],[{...e,...bad}]),null);
  for(const bad of [{status:"ended",reason:"busy"},{direction:"inbound"},{destinationNumber:"0611111111"}])
    assert.equal(plan(p,"owner",end,[p,{...v,...bad}],[e]),null);
  assert.equal(plan(p,"ander",end,[p,v],[e]),null);
  assert.equal(plan(p,"owner",end,[p,v,{...v,id:"v2",callId:"tweede"}],[e]),null);
  assert.equal(plan(p,"owner",end,[p,v],[e,e]),null);
  assert.equal(plan(p,"owner",end,[p],[e]),null);
  assert.equal(plan(p,"owner",end,[p,{...v,timestamp:new Date(e.end),status:"ended",reason:e.reason}],[e])?.proposed.timestamp.getTime(),e.first);
});
test("Uitval bij ophangen, notitie eerder dan eindbericht, tweede verwerking doet niets",async()=>{
  const events=[source];
  let conflict=true;
  const call={...v,points:0,projectId:"behouden"};
  let mutations=0;
  const tx={
    $queryRaw:async()=>[source],
    pbxEvent:{
      findMany:async({where}:{where:{callId?:object}})=>where.callId ? events.filter(r=>r.id.startsWith(pairPrefix)):[source],
      findFirst:async()=>events.find(r=>r.id.startsWith(pairPrefix)),
      findUnique:async()=>conflict?{callId:v.id,createdAt:new Date(end+60000)}:events.find(r=>r.id.startsWith(endPrefix)),
      create:async({data}:{data:typeof source})=>events.push(data)
    },
    call:{
      findUnique:async()=>({...p,notes:[{id:p.id+"-note"}]}),
      findMany:async()=>[p,call],
      updateMany:async({data}:{data:object})=>{mutations++;Object.assign(call,data);return {count:1};}
    },
    appSetting:{findUnique:async()=>null}
  } as unknown as Prisma.TransactionClient;
  assert.equal((await waiting(tx,end+60000)).length,1);
  assert.equal(await reconcile(tx,source,"owner",[]),false);
  assert.equal(await reconcile(tx,source,"owner",[e]),false);
  assert.equal(mutations,0);
  conflict=false;
  assert.equal(await reconcile(tx,source,"owner",[e]),true);
  assert.equal(await reconcile(tx,source,"owner",[e]),false);
  assert.equal((await waiting(tx,end+61000)).length,0);
  assert.equal(events.length,4);
  assert.equal(mutations,1);
  assert.equal(call.status,"ended");
  assert.equal(call.reason,"completed");
  assert.equal(call.projectId,"behouden");
  assert.equal(+call.timestamp,+v.timestamp);
  assert.equal(+events[1].createdAt,e.end);
  const links=events.filter(r=>r.id.startsWith(pairPrefix));
  assert.deepEqual(pairedRows(links,[{...p,_count:{notes:1}},{...call,_count:{notes:0}}],"owner").get(v.id),{id:p.id,notes:1});
});

test("Een tweede gesprek na een aantoonbaar afgesloten kort gesprek blijft koppelbaar",()=>{
  const older={...v,id:"oud",callId:"apart",timestamp:new Date(at-67601),status:"ended",reason:"completed"};
  const proof={callId:older.id,createdAt:new Date(at-58617)};
  const calls=[p,v,older];
  assert.equal(plan(p,"owner",end,calls,[e],[proof])?.v.id,v.id);
  assert.equal(plan(p,"owner",end,calls,[e]),null);
  for(const time of [at-80000,at-4000,at,end])
    assert.equal(plan(p,"owner",end,calls,[e],[{...proof,createdAt:new Date(time)}]),null);
  for(const change of [{status:"in-progress"},{callId:v.callId},{id:"pbxspraak-oud"},{timestamp:new Date(at-45000)}])
    assert.equal(plan(p,"owner",end,[p,v,{...older,...change}],[e],[proof]),null);
  assert.equal(plan(p,"owner",end,calls,[e],[proof,proof]),null);
});
