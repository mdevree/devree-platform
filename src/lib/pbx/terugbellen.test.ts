import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {matches,outcome,outcomes,reasonFilter,prefix} from "./uitkomst";
import {choice,target,valid,type Job} from "./terugbellen";
test("Begroeting is geen medewerker en handmatige taak verandert de uitkomst niet",()=>{
  assert.equal(outcome(false,"manual"),"no-answer");
  assert.equal(outcome(false,"callback"),"requested");
  assert.equal(outcome(true,"callback"),"completed");
  const results=outcomes([{id:prefix+"a",callId:"no-answer:key"}]);
  assert.deepEqual(reasonFilter(results,"completed"),{OR:[{id:{in:[]}},{id:{notIn:["a"]},reason:"completed"}]});
  const key="x".repeat(40),at=Date.now(),line="+31100000000";
  const evidence={key,at,line,connected:false,fingerprint:createHash("sha256").update(key+"+31612345678").digest("hex")};
  const row={id:"a",callerNumber:"0612345678",timestamp:new Date(at-1000),destinationNumber:"0100000000"};
  assert.ok(matches(evidence,row));
  assert.ok(!matches(evidence,{...row,callerNumber:"anoniem"}));
  assert.ok(!matches(evidence,{...row,timestamp:new Date(at+3000)}));
  assert.ok(!matches(evidence,{...row,destinationNumber:"0181000000"}));
});
test("Eigen keuze boven rooster, geen interne, eigen of betaalnummers, geen oude opdrachten",()=>{
  for(const id of ["604","605"] as const){
    assert.equal(choice(id,null),"balie");assert.equal(choice(id,"mobiel"),"mobiel");
  }
  assert.equal(choice("602","mobiel"),"auto");
  for(const number of ["201","405","+31103076134","0181611919","0900123456","112","0600000000","+44123456789","0612345678@x"])assert.equal(target(number),null);
  const job:Job={employee:"604",state:"pending",device:"mobiel",id:"a".repeat(32),number:"0612345678",at:100};
  assert.ok(valid(job,500));assert.ok(!valid({...job,state:"claimed"},500));assert.ok(!valid(job,10100));
});

import {allowedProbe,probeNumber} from "./terugbellen";
test("010 blijft geblokkeerd, proef vereist apart en tijdig vrijgegeven verzoek van eigenaar",()=>{
  const grant={requestId:"uniek",expires:123456};
  assert.equal(allowedProbe(grant,"602",1000),"uniek");
  assert.equal(allowedProbe(grant,"605",1000),null);
  assert.equal(allowedProbe(grant,"602",123456),null);
  assert.equal(allowedProbe({used:true},"602",1000),null);
  const job:Job={employee:"602",state:"pending",device:"auto",id:"a".repeat(32),number:probeNumber,at:100};
  assert.ok(valid(job,500));assert.ok(!valid({...job,employee:"604",device:"mobiel"},500));
  assert.ok(!valid({...job,number:"0103076134"},500));
  assert.equal(target(probeNumber),null);
});
