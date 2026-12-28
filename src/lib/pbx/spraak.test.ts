import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {approvedNote} from "./spraak";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const key=publicKey.export({format:"der",type:"spki"}).toString("base64");
const now=Math.floor(Date.now()/1000);
const data={v:1,ext:"201",id:"a".repeat(32),test:true,peer:"Proef",direction:"inbound",at:now-50,end:now-10,sent:now,note:"Automatische proef"};
const sig=(s:string)=>sign(null,Buffer.from(s),privateKey).toString("base64");
function check(d:object){
  const raw=JSON.stringify({...data,...d});
  return approvedNote(raw,sig(raw),key);
}
test("alleen ondertekende spraaknotities voor toegestane toestellen",()=>{
  const raw=JSON.stringify(data);
  assert.equal(approvedNote(raw+" ",sig(raw),key),null);
  assert.equal(approvedNote(raw,sig(raw),undefined),null);
  for(const d of [{ext:"202"},{id:"x"},{id:1},{test:false},{sent:now-125},{end:now-44000,at:now-45000},{note:"<html>"},{peer:"*43"},{mauticContactId:1}])assert.equal(check(d),null);
  const a=check({}),b=check({note:"anders"});
  assert.ok(a && b);
  assert.equal(a.id,b.id);assert.equal(a.note.id,b.note.id);assert.equal(a.points,0);
  assert.equal(a.destinationNumber,"201");
  assert.equal(check({test:false,peer:"202",direction:"outbound"})?.destinationNumber,"202");
});
test("Ondertekening omvat de optionele belkaart zonder wijziging van de notitie",()=>{
  const kaart={kern:"Zoekt een andere woning.",moment:"Buurtborrel",datum:"2027-01-08"};
  const raw=JSON.stringify({...data,test:false,peer:"+31611111111",kaart});
  assert.equal(approvedNote(raw,sig(raw),key)?.note.note,data.note);
  assert.equal(approvedNote(raw.replace("Buurtborrel","Buurtdag"),sig(raw),key),null);
});
