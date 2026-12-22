import {test} from "node:test";
import assert from "node:assert/strict";
import { callbackSource, callbackForm } from "./manualCallback";

const incoming={id:"proef1",direction:"inbound",callerNumber:"010 123 4567"};
test("Alleen de zichtbare inkomende oproep bepaalt nummer en unieke sleutel",()=>{
  assert.deepEqual(callbackSource(incoming),{phone:"+31101234567",key:"call:proef1"});
  assert.deepEqual(callbackSource({...incoming,callerNumber:"+31101234567"}),callbackSource(incoming));
  assert.notEqual(callbackSource({...incoming,id:"proef2"})?.key,callbackSource(incoming)?.key);
  for(const delta of [{direction:"outbound"},{id:"pbxspraak-test"},{reason:"pbx-201"},{callerNumber:"anoniem"},{callerNumber:"201"},{id:"../pad"}]) {
    assert.equal(callbackSource({...incoming,...delta}),null);
  }
});
test("Medewerker verplicht, deadline in de toekomst, vrij tekstveld begrensd",()=>{
  const now=new Date("2026-12-22T09:00:00Z");
  const form={assigneeId:"test",note:" Bel terug ",dueDate:null};
  assert.deepEqual(callbackForm({...form,phone:"anders",creatorId:"ander"},now),{...form,note:"Bel terug"});
  for(const delta of [{assigneeId:""},{note:"a".repeat(2001)},{dueDate:"verleden"},{dueDate:now.toISOString()},{dueDate:"2027-02-31T12:15:00.000Z"}]) {
    assert.equal(callbackForm({...form,...delta},now),null);
  }
  assert.equal(callbackForm({...form,dueDate:"2026-12-22T09:05:00.000Z"},now)?.dueDate?.toISOString(),"2026-12-22T09:05:00.000Z");
});
