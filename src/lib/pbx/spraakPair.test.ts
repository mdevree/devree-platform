import {test} from "node:test";
import assert from "node:assert/strict";
import { findPair, pairedRows, pairPrefix } from "./spraakPair";

const at = new Date("2026-03-20T08:00:00Z");
const end = at.getTime()+185000;
const pbx = {id:"pbxspraak-"+"a".repeat(32),callId:"pbxspraak-"+"a".repeat(32),direction:"outbound",callerNumber:"201",
  destinationNumber:"0612345678",status:"ended",reason:"pbx-201",timestamp:at,updatedAt:new Date(end+120000),
  destinationUser:"owner",_count:{notes:1}};
const voys = {...pbx,id:"c1234",callId:"voys-test-1",callerNumber:"+31181611919",
  destinationNumber:"+31612345678",reason:"completed",timestamp:new Date(+at-4253),updatedAt:new Date(end+1712),destinationUser:"",_count:{notes:0}};
const ends=[{callId:voys.id,createdAt:new Date(end+1712)}];
const link={id:pairPrefix+voys.id,callId:pbx.id};
test("201 en Voys worden alleen bij één duidelijke kandidaat samengevoegd",()=>{
  assert.equal(findPair(pbx,end,[pbx,voys],ends),voys.id);
  assert.equal(findPair(pbx,end,[voys],[]),null);
  assert.equal(findPair(pbx,end,[voys],[{callId:voys.id,createdAt:new Date(end+5000)}]),null);
  assert.equal(findPair(pbx,end,[{...voys,updatedAt:new Date(end+90000)}],ends),voys.id);
  for (const change of [{callerNumber:"202"},{destinationNumber:"0612345677"},{direction:"inbound"},
    {status:"in-progress"},{reason:"busy"},{timestamp:new Date(+at-50000)}]) {
    assert.equal(findPair(pbx,end,[{...voys,...change}],ends),null);
  }
  assert.equal(findPair({...pbx,destinationNumber:"Afgeschermd"},end,[voys],ends),null);
  assert.equal(findPair(pbx,end,[voys,{...voys,id:"again",reason:"busy"}],ends),null);
  assert.equal(findPair(pbx,end,[voys,{...pbx,id:"pbxspraak-b"}],ends),null);
  assert.equal(findPair(pbx,end,[],ends),null);
  assert.equal(findPair({...pbx,direction:"inbound",destinationNumber:"201",callerNumber:"0612345678"},end,[
    {...voys,direction:"inbound",callerNumber:"+31612345678",destinationNumber:"0103076134"}
  ],ends),voys.id);
});
test("uitsluitend weergave voor de eigenaar, geen koppeling aan een verdwenen of afwijkende regel",()=>{
  assert.deepEqual(pairedRows([link],[pbx,voys],"owner").get(voys.id),{id:pbx.id,notes:1});
  assert.equal(pairedRows([link],[pbx,voys],"other").size,0);
  assert.equal(pairedRows([link],[pbx],"owner").size,0);
  assert.equal(pairedRows([link],[pbx,{...voys,destinationNumber:"202"}],"owner").size,0);
  assert.equal(pairedRows([{...link,id:"callback:"+voys.id}],[pbx,voys],"owner").size,0);
});

test("Korte eerdere Voys-oproep heeft een eigen eindbewijs nodig",()=>{
  const older={...voys,id:"eerder",callId:"apart",timestamp:new Date(+at-67601)};
  const proof={callId:older.id,createdAt:new Date(+at-58617)};
  const rows=[pbx,older,voys];
  assert.equal(findPair(pbx,end,rows,ends),null);
  assert.equal(findPair(pbx,end,rows,[proof,...ends]),voys.id);
  assert.equal(findPair(pbx,end,rows,[{...proof,createdAt:new Date(+at-6000)},...ends]),null);
  assert.equal(findPair(pbx,end,rows,[proof,proof,...ends]),null);
});
