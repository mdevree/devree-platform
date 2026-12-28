import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {eligibleVoiceRequest,parseVoiceMessage} from "./voiceMessage";
const load=createRequire(__filename);
const hash="a".repeat(64);
const input={callId:"b".repeat(40),recordingHash:hash,topic:"verkoop",opportunity:"verkoop",
  transcript:"Ik wil mijn huis verkopen. Belt u terug?",evidence:"Ik wil mijn huis verkopen."};
const row={id:"proef",kind:"callback",recordingHash:hash,recordingDeletedAt:null,task:{status:"open",completedAt:null}};
test("Een kans vereist een letterlijk citaat. Geen opdracht op basis van de menukeuze",()=>{
  assert.deepEqual(parseVoiceMessage(input),input);
  assert.ok(parseVoiceMessage({...input,topic:"bezichtiging",opportunity:"geen",evidence:""}));
  for(const change of [{topic:"onbekend"},{opportunity:"urgent"},{evidence:"Mijn woning verkopen"},
    {transcript:""},{transcript:"a".repeat(5001)},{callId:"12"},{recordingHash:""},{evidence:""}]){
    assert.equal(parseVoiceMessage({...input,...change}),null);
  }
  assert.ok(eligibleVoiceRequest(row,hash));
  for(const change of [{kind:"manual"},{task:null},{recordingHash:"b".repeat(64)},{recordingDeletedAt:new Date()},
    {task:{status:"afgerond",completedAt:new Date(0)}}]){
    assert.equal(eligibleVoiceRequest({...row,...change},hash),false);
  }
});
function stub(path:string,value:unknown) {
  const resolved=load.resolve(path);
  load.cache[resolved]={id:resolved,filename:resolved,loaded:true,exports:value} as NodeJS.Module;
}
let allow=false, signed=false, shared=false, writes=0;
let saved:Record<string,string>|null=null;
stub("../auth",{auth:async()=>signed?{user:{id:"user"}}:null});
stub("./auth",{pbxServiceAuthorized:()=>allow});
stub("./spraakView",{speechAccess:async()=>({shared})});
const tx={
  pbxRequest:{findUnique:async()=>({...row,voiceMessage:saved})},
  pbxVoiceMessage:{create:async({data}:{data:Record<string,string>})=>{writes++;saved=data;},
    findMany:async()=>[1,2].map(n=>({opportunity:"verkoop",request:{id:String(n),taskId:"a",task:{assignee:{name:"Test"}}}}))},
};
stub("../prisma",{prisma:{...tx,$transaction:async(fn:(db:typeof tx)=>unknown)=>fn(tx)}});
const {POST,GET}=load("../../app/api/pbx/inspreek/route");
function post(data:object){
  const body=JSON.stringify(data);
  return POST(new Request("https://example.test",{method:"POST",body,
    headers:{"content-type":"application/json","content-length":String(Buffer.byteLength(body))}}));
}
test("Alleen PBX mag aanleveren, één transcript per opname en één kans per open taak",async()=>{
  assert.equal((await post(input)).status,401);
  allow=true;
  assert.equal((await post({...input,recordingHash:"c".repeat(64)})).status,409);
  assert.equal((await post(input)).status,201);
  assert.equal((await post(input)).status,200);
  assert.equal((await post({...input,transcript:input.transcript+" Ja."})).status,409);
  assert.equal(writes,1);
  assert.equal((await GET()).status,401);
  signed=true;
  assert.equal((await GET()).status,403);
  shared=true;
  const result=await (await GET()).json();
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].transcript,undefined);
});
