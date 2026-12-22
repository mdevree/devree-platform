import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {NextRequest} from "next/server";

const load=createRequire(__filename);
function stub(path:string,value:unknown) {
  const resolved=load.resolve(path);
  load.cache[resolved]={id:resolved,filename:resolved,loaded:true,exports:value} as NodeJS.Module;
}
const card={id:7,name:"A. Voorbeeld",realworks:true};
const phone="+31600000001";
let writes=0, linked=true, allowed=true, changed=false;
const row={id:"test",direction:"outbound",destinationNumber:phone,callerNumber:"201",status:"ended",
  reason:"completed",contactName:null,mauticContactId:null,updatedAt:new Date(),phone};
const store={
  findUnique:async()=>row,
  updateMany:async({where,data}:{where:typeof row; data:{contactId?:number,mauticContactId?:number,contactName:string}})=>{
    assert.equal(where.id,row.id);
    assert.equal(where.updatedAt,row.updatedAt);
    assert.equal(data.contactId??data.mauticContactId,7);
    assert.equal(data.contactName,card.name);
    writes++;
    return {count:1};
  },
};
stub("../auth",{auth:async()=>({user:{id:"test"}})});
stub("../prisma",{prisma:{call:store,pbxRequest:store}});
stub("./spraakView",{
  speechAccess:async()=>({shared:allowed?"owner":null}),
  speechLinks:async()=>new Map(linked?[["test",{id:"s"}]]:[]),
  automaticSpeechIds:async()=>new Set(["s"]),
});
stub("../mautic",{mauticFetch:async()=>Response.json({total:1,contacts:{
  7:{isPublished:true,id:7,fields:{all:{mobile:phone,firstname:changed?"Anders":card.name,realworks_code:"test"}}}
}})});
process.env.MAUTIC_CLIENT_ID="fixture";
const routes=[load("../../app/api/calls/[id]/contact/route"),load("../../app/api/pbx/requests/[id]/route")];
async function patch(i:number,id="test") {
  const response=await routes[i].PATCH(new NextRequest("https://example.test/",{method:"PATCH",
    body:JSON.stringify({fromPhone:true,card,contactId:7,mauticContactId:7})}),{params:Promise.resolve({id})});
  return response.status;
}
test("bevestigde selectie controleert opnieuw de kaart, autorisatie, spraaklink en versie",async()=>{
  allowed=false;
  for (const i of [0,1]) assert.equal(await patch(i),403);
  allowed=true;linked=false;
  assert.equal(await patch(0),409);
  linked=true;changed=true;
  for (const i of [0,1]) assert.equal(await patch(i),409);
  changed=false;
  assert.equal(await patch(0,"pbxspraak-test"),403);
  assert.equal(writes,0);
  for (const i of [0,1]) assert.equal(await patch(i),204);
  assert.equal(writes,2);
});
