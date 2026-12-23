import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {base,bucket,seal,url} from "./taallink";

test("Nummerweergave toont alleen vier cijfers van een geldige, bij de oproep passende link",async t=>{
 const old=process.env.PBX_SERVICE_SECRET;
 process.env.PBX_SERVICE_SECRET=randomBytes(32).toString("hex");
 try {
  const now=Math.floor(Date.now()/1000);
  const ticket={id:"e1000000000040008000000000000000",phone:"+31610001234",at:now};
  const token=seal(ticket);
  let callId="linklimiet:"+bucket(ticket.phone);
  const read=t.mock.fn(async()=>({callId}));
  const write=t.mock.fn(async()=>{throw Error("Geen schrijfactie")});
  const globals=globalThis as typeof globalThis & {prisma?:unknown};
  const original=globals.prisma;
  globals.prisma={pbxEvent:{findUnique:read},$transaction:write};
  t.after(()=>{globals.prisma=original});
  const {POST}=await import("../../app/api/public/taal/route");
  const request=(data:object,origin=base)=>{
   const body=JSON.stringify(data);
   return POST(new Request(url,{method:"POST",body,headers:{
    origin,"content-type":"application/json","content-length":String(Buffer.byteLength(body))
   }}));
  };
  const preview={token,action:"preview"};
  assert.equal((await request(preview,"https://example.org")).status,403);
  assert.equal((await request({...preview,token:seal({...ticket,at:now-1801})})).status,400);
  assert.equal((await request({...preview,lang:"en"})).status,400);
  assert.equal((await request({...preview,action:"other",lang:"en"})).status,400);
  assert.equal(read.mock.callCount(),0);
  for(let i=0;i<2;i++){
   const r=await request({...preview,phone:"+31610009876"});
   assert.equal(r.status,200);
   assert.match(r.headers.get("cache-control")||"",/no-store/);
   assert.deepEqual(await r.json(),{last4:"1234"});
  }
  callId="andere-claim";
  const mismatch=await request(preview);
  assert.equal(mismatch.status,404);
  assert.equal(await mismatch.text(),"");
  assert.equal(write.mock.callCount(),0);
 }finally{
  if(old===undefined)delete process.env.PBX_SERVICE_SECRET;
  else process.env.PBX_SERVICE_SECRET=old;
 }
});
