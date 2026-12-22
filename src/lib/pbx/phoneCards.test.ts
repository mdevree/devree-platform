import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";

const load=createRequire(__filename);
let queries=0;
const phone="+31600000001";
function hit(id:number,name:string, raw=phone) {
  return {id,isPublished:true,fields:{all:{firstname:name,lastname:"",phone:raw,mobile:phone,realworks_code:id===3?"demo":null}}};
}
const contacts={1:hit(1,"A. Proef","0600000001"),2:hit(2,"A. Proef"),3:hit(3,"A. Proef")};
const path=load.resolve("../mautic");
load.cache[path]={id:path,filename:path,loaded:true,exports:{mauticFetch:async (url:string)=>{
  queries++;
  const q = new URL(url,"https://example.test").searchParams;
  assert.ok([...q.values()].includes("mobile") && [...q.values()].includes("phone"));
  assert.ok([...q.values()].includes(phone) && [...q.values()].includes("0600000001"));
  return Response.json({total:"3",contacts});
}}} as NodeJS.Module;
process.env.MAUTIC_CLIENT_ID="fixture";
const {missingPeer,parseCards,phoneHints,dutchNumber}=load("./phoneCards") as typeof import("./phoneCards");

test("alleen het externe nummer van een zichtbare PBX-oproep zonder koppeling",()=>{
  const row={direction:"outbound",callerNumber:"201",destinationNumber:"06 0000 0001",mauticContactId:null,contactName:null,reason:"completed"};
  assert.equal(missingPeer(row,true),phone);
  assert.equal(missingPeer(row,false),null);
  assert.equal(missingPeer({...row,contactName:"Kantoorhistorie"},true),null);
  assert.equal(missingPeer({...row,mauticContactId:42},true),null);
  assert.equal(missingPeer({...row,direction:"inbound",callerNumber:"0031600000001"},true),phone);
  for (const n of ["201","Afgeschermd",null,"+32600000001","+3160000000123"]) assert.equal(dutchNumber(n),null);
});

test("gelijke namen samen tonen en alle kaarten afzonderlijk behouden", async()=>{
  const [a,b]=await Promise.all([phoneHints([phone,phone,null]),phoneHints([phone])]);
  assert.equal(queries,1);
  assert.equal(a.get(phone)?.label,"A. Proef");
  assert.deepEqual(b.get(phone)?.cards.map(c=>c.id),[3,1,2]);
  assert.deepEqual(Object.keys(a.get(phone)!.cards[0]).sort(),["id","name","realworks"]);
});

test("afwijkende namen, lege kaarten, onvolledige antwoorden en verkeerd nummer",()=>{
  const two={1:contacts[1],2:hit(2,"B. Test")};
  assert.equal(parseCards(phone,{total:2,contacts:two})?.label,"A. Proef / B. Test");
  assert.equal(parseCards(phone,{total:2,contacts:{...two,2:hit(2,"")}})?.label,"");
  assert.equal(parseCards(phone,{total:3,contacts:two}),null);
  assert.equal(parseCards(phone,{total:2,contacts:{...two,2:{...two[2],isPublished:false}}}),null);
  assert.equal(parseCards("+31600000002",{total:2,contacts:two}),null);
});

test("gewijzigde kaart vraagt een nieuwe keuze",()=>{
  const {sameChoice}=load("./phoneCards") as typeof import("./phoneCards");
  const parsed=parseCards(phone,{total:3,contacts})!;
  const selected=parsed.cards[0];
  assert.equal(sameChoice(parsed,3,selected),selected);
  assert.equal(sameChoice(parsed,1,selected),undefined);
  assert.equal(sameChoice(parsed,3,{...selected,name:"Anders"}),undefined);
  assert.equal(sameChoice(parsed,3,{...selected,realworks:false}),undefined);
  assert.equal(sameChoice(null,3,selected),undefined);
});
