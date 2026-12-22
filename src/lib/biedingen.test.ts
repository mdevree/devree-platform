import test from "node:test";
import assert from "node:assert/strict";
import {parseBids,attachBid,latestBids} from "./biedingen";

const row=["00000000-0000-4000-8000-000000000001","Lopend","Bod","313.500,25","08-05-2026 14:55","Testlaan 10 A, 1111 AA Teststad","geen","bedenktijd"];
const seen="2026-05-09T12:15:00.000Z";
const now=Date.parse(seen);
const [bid]=parseBids({seen,rows:[row]},now);
const p={id:"p",realworksId:"SE10000",woningAdres:"Testlaan 10 A",woningPostcode:"1111AA",woningPlaats:"TESTSTAD",projectStatus:"ACTIEF",status:"actief",cancelledAt:null,createdAt:new Date("2026-01-01")};
test("Geld in centen en twee afzonderlijke brondatums",()=>{
  assert.equal(bid.priceCents,31350025);
  assert.equal(bid.bidLocal,"2026-05-08T14:55");
  assert.equal(bid.extraLocal,null);
  assert.equal(parseBids({seen,rows:[row.with(4,row[4]+"\n09-05-2026 10:00")]},now)[0].extraLocal,"2026-05-09T10:00");
});
test("Weiger onbevestigde indeling, extra velden, herhaalde ID en verouderde invoer",()=>{
  for(const rows of [[row,row],[],[row.with(3,"123,456.78")],[row.with(4,"31-02-2026 09:00")],[row.with(1,"Onbekend")],[row.with(0,"geen")],[row.concat("privé")],[row.with(6,"opmerking")]]){
    assert.throws(()=>parseBids({seen,rows},now));
  }
  assert.throws(()=>parseBids({seen,rows:[row]},now+7200000));
  assert.equal(parseBids({seen,rows:[row]},now)[0].id,bid.id);
});
test("Alleen één uniek verkoopproject met volledig gelijk adres",()=>{
  assert.equal(attachBid(bid,[p]).projectId,"p");
  for(const change of [{woningAdres:"Testlaan 10"},{woningAdres:"Testlaan 10 B"},{woningPlaats:"Dorp"},{woningPostcode:"1111AB"},{projectStatus:"GEANNULEERD"},{status:"geannuleerd"},{cancelledAt:new Date()},{createdAt:new Date("2026-05-08T13:00:00Z")},{createdAt:new Date("2026-06-01")}]){
    assert.equal(attachBid(bid,[{...p,...change}]).projectId,null);
  }
  assert.equal(attachBid({...bid,address:null},[p]).projectId,null);
  assert.equal(attachBid(bid,[p,{...p,id:"q",realworksId:"SE20000"}]).projectId,null);
  assert.equal(attachBid(bid,[p],[{projectId:"q",objectCode:"SE20000",linkState:"uniek_adres"}]).linkState,"conflict");
});
test("Geen actuele intrekking terugprojecteren en geen oude stand tonen bij ontbrekende koppeling",()=>{
  const a={...bid,receivedAt:new Date(now+100),projectId:"p"};
  const b={...a,observedAt:new Date(now+1000),receivedAt:new Date(now+1200),status:"Ingetrokken",projectId:null};
  assert.deepEqual(latestBids([b,a],new Date(now)),[]);
  assert.deepEqual(latestBids([b,a],new Date(now+1100)),[a]);
  assert.deepEqual(latestBids([a,b]),[b]);
  assert.deepEqual(latestBids([a,b]).filter(x=>x.projectId==="p"),[]);
});
