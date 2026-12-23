import test from "node:test";
import assert from "node:assert/strict";
import {newForm,parseWebsiteRequest,requestedLanguage,websiteNumber} from "./websiteCallback";
import {saveLanguage} from "./taalContact";
import {page} from "./taalpagina";
test("Deelbaar formulier begrenst nummers, tijd en herkomst van de keuze",()=>{
 const old=process.env.PBX_SERVICE_SECRET;
 process.env.PBX_SERVICE_SECRET="z".repeat(40);
 try{
 const now=Date.now(),proof=newForm(now-2000), input={proof,phone:"06 10 00 12 34",lang:"pl",website:""};
 const v=parseWebsiteRequest(input,now)!;
 assert.equal(v.number,"+31610001234");
 assert.equal(requestedLanguage(v.callId),"pl");
 assert.equal(requestedLanguage("taalverzoek:123"),null);
 assert(page(proof).includes(proof));
 assert(!page().includes(proof));
 for(const phone of ["112","201","0900123456","0181611919","+31103076134","123","06abcdef01"])assert.equal(websiteNumber(phone),null);
 assert.equal(websiteNumber("+48 500 000 000"),"+48500000000");
 for(const bad of [{lang:"xx"},{website:"ad"},{proof:proof.slice(1)},{proof:newForm(now)},{proof:newForm(now-3600001)}])assert.equal(parseWebsiteRequest({...input,...bad},now),null);
 }finally{if(old===undefined)delete process.env.PBX_SERVICE_SECRET;else process.env.PBX_SERVICE_SECRET=old}
});
test("Relatiecontrole, twee kaarten, nieuwe kaart zonder campagne en teruglezing",async()=>{
 const phone="+31610001234";
 const create=(id:number)=>({id,isPublished:true,fields:{all:{phone:null,mobile:"06-10001234",preferred_locale:""}}});
 let contacts=[create(21),create(22)],reservations=0,patches=0;
 const reserve=async()=>{reservations++};
 const api=async(path:string,method?:string,data?:Record<string,string>)=>{
  if(path.startsWith("?"))return {total:contacts.length,contacts};
  if(method==="POST"){
   assert.deepEqual(data,{mobile:phone,preferred_locale:"pl"});
   const c=create(23);c.fields.all.preferred_locale="pl";contacts.push(c);return {contact:c};
  }
  const c=contacts.find(r=>r.id===Number(path.split("/")[1]))!;
  if(method==="PATCH"){assert.deepEqual(data,{preferred_locale:"pl"});patches++;c.fields.all.preferred_locale="pl";}
  return {contact:c};
 };
 await assert.rejects(saveLanguage(api,phone,"pl",null,reserve),/multiple/);
 await assert.rejects(saveLanguage(api,phone,"pl",77,reserve),/mismatch/);
 assert.equal((await saveLanguage(api,phone,"pl",22,reserve)).id,22);
 assert.equal(contacts[0].fields.all.preferred_locale,"");
 assert.equal(patches,1);
 contacts=contacts.slice(1);
 await saveLanguage(api,phone,"pl",null,reserve);
 assert.equal(patches,1);
 contacts=[];
 await assert.rejects(saveLanguage(async()=>({total:1,contacts:[]}),phone,"pl",null,reserve),/incomplete/);
 assert.equal(reservations,0);
 assert.equal((await saveLanguage(api,phone,"pl",null,reserve)).id,23);
 assert.equal(reservations,1);
});
