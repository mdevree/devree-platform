import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from "node:crypto";

export const languages = ["en","pl","tr","es","ru","pt-PT","zh-Hans","fr","uk","pt-BR","zh-Hant","de","it","ar","af","ak","am","az","be","bg","bn","ca","cs","da","el","et","eu","fa","fi","fil","gl","gu","ha","he","hi","hr","hu","hy","id","is","ja","jv","ka","kk","km","kn","ko","lo","lt","lv","mk","ml","mn","mr","ms","my","ne","no","pa","ro","rw","sd","si","sk","sl","sq","sr","su","sv","sw","ta","te","th","ur","uz","vi","zu"];
export const shortList=["en","pl","tr","uk"];
export const base="https://www.devreemakelaardij.nl";
export const url=base+"/terugbellen/taal";
export type Ticket={id:string;phone:string;at:number};
function key(purpose:string) {
 const secret=process.env.PBX_SERVICE_SECRET;
 if(!secret||secret.length<32)throw Error("Geen sleutel");
 return createHmac("sha256",secret).update("dv-taallink-v1-"+purpose).digest();
}
export function bucket(phone:string) {
 return createHmac("sha256",key("limit")).update(phone).digest("hex").slice(0,32);
}
function valid(t:Ticket,ttl:number,now:number) {
 return typeof t.id==="string"&&/^e[0-4][a-f0-9]{10}4[a-f0-9]{3}[89ab][a-f0-9]{15}$/.test(t.id)
   &&typeof t.phone==="string"&&/^\+316[1-58]\d{7}$/.test(t.phone)
   &&Number.isSafeInteger(t.at)&&t.at<=now+3&&now-t.at<ttl;
}
export function approved(t:Ticket,sig:string,now:number){
 if(!t||!valid(t,100,now)||!/^[a-f0-9]{64}$/.test(sig))return false;
 const expected=createHmac("sha256",key("send")).update([t.id,t.phone,t.at].join("|")).digest();
 return timingSafeEqual(expected,Buffer.from(sig,"hex"));
}
export function seal(t:Ticket) {
 const iv=randomBytes(12);
 const aes=createCipheriv("aes-256-gcm",key("url"),iv);
 const data=Buffer.concat([aes.update(JSON.stringify(t)),aes.final()]);
 return Buffer.concat([iv,aes.getAuthTag(),data]).toString("base64url");
}
export function unseal(token:string,now:number):Ticket|null {
 if(typeof token!=="string"||!/^[a-zA-Z0-9_-]{80,240}$/.test(token))return null;
 try{
  const b=Buffer.from(token,"base64url");
  if(b.toString("base64url")!==token)return null;
  const aes=createDecipheriv("aes-256-gcm",key("url"),b.subarray(0,12));
  aes.setAuthTag(b.subarray(12,28));
  const obj=JSON.parse(Buffer.concat([aes.update(b.subarray(28)),aes.final()]).toString());
  return valid(obj,1800,now)?obj:null;
 }catch{return null}
}
export const claimId=(id:string)=>"taallink:"+id;
export const taskKey=(id:string)=>"taalverzoek:"+id;
export function details(tag:string){
 if(!languages.includes(tag))throw Error("Taal onbekend");
 const label=new Intl.DisplayNames(["nl"],{type:"language"}).of(tag);
 return "Terugbellen in het "+label+" ("+tag+"). "+(shortList.includes(tag)?"":"Controleer eerst of hulp in deze taal beschikbaar is. ")+"Deze keuze geldt alleen voor dit verzoek.";
}
export async function jsonBody(req:Request,max=600){
 if(req.headers.get("content-type")?.split(";")[0]!=="application/json"||!req.body)return null;
 const n=Number(req.headers.get("content-length"));
 if(!Number.isInteger(n)||n<2||n>max)return null;
 const raw=await req.text();
 if(Buffer.byteLength(raw)!==n)return null;
 try{return JSON.parse(raw)}catch{return null}
}
