import test from "node:test";
import assert from "node:assert/strict";
import { phoneTarget, webPhoneAllowed, deskAllowed } from "./phone";
test("webtelefoon vereist een specifieke gebruiker",()=>{
  assert.equal(webPhoneAllowed(undefined,undefined),false);
  assert.equal(webPhoneAllowed("",""),false);
  assert.equal(webPhoneAllowed("ander","eigenaar"),false);
  assert.equal(webPhoneAllowed("eigenaar","eigenaar"),true);
});
test("uitsluitend interne toestellen en standaard Nederlandse bestemmingen",()=>{
  for (const raw of ["+31 (0)6 1234 5678","0031 6-12345678","0612345678"])
    assert.equal(phoneTarget(raw),"0612345678");
  for (const raw of ["201","202","0851234567","0881234567"]) assert.equal(phoneTarget(raw),raw);
  for (const raw of ["","43","007","112","0900123456","+44123456789","sip:201","**202","201;10","06000&1234"])
    assert.equal(phoneTarget(raw),null);
});
test("balie geeft alleen de aangewezen accounts toegang tot toestel 202",()=>{
  for (const list of [undefined,"","*","a,,b","a,b,c,d"]) assert.equal(deskAllowed("a",list),false);
  assert.equal(deskAllowed("a","aa,b"),false);
  assert.equal(deskAllowed("b","a,b"),true);
  assert.equal(webPhoneAllowed("b","a"),false);
  assert.equal(deskAllowed(undefined,"a,b"),false);
});
