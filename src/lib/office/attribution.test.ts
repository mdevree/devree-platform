import test from "node:test";
import assert from "node:assert/strict";
import {NextRequest} from "next/server";
import {OPTIONS,POST} from "../../app/api/public/ads-touchpoints/route";
const endpoint="https://kantoor.example.invalid/api/public/ads-touchpoints";
const origins=["https://devreemakelaardij.nl","https://www.devreemakelaardij.nl"];
test("Websitebeacon kan alleen vanaf beide eigen domeinen door de browsercontrole",async()=>{
 for(const origin of origins){
 const response=await OPTIONS(new NextRequest(endpoint,{method:"OPTIONS",headers:{origin}}));
 assert.equal(response.status,204);
 assert.equal(response.headers.get("Access-Control-Allow-Origin"),origin);
 assert.equal(response.headers.get("Access-Control-Allow-Credentials"),"true");
 }
 const unknown=await OPTIONS(new NextRequest(endpoint,{method:"OPTIONS",headers:{origin:origins[1]+".example.invalid"}}));
 assert.equal(unknown.status,403);
 assert.equal(unknown.headers.get("Access-Control-Allow-Credentials"),null);
});
test("Geen klik opgeslagen bij afwezig of geweigerd toestemmingssignaal",async()=>{
 for(const value of [undefined,"unknown","denied"]){
 const r=await POST(new NextRequest(endpoint,{method:"POST",headers:{origin:origins[0]},body:JSON.stringify({eventType:"phone_click",consentMarketing:value,consentAnalytics:value})}));
 assert.equal(r.status,204);
 }
});
