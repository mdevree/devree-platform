import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {normalizePbxPhone} from "./core";
import {languages} from "./taallink";
import {target} from "./terugbellen";

function digest(value:string) {
 const key=process.env.PBX_SERVICE_SECRET;
 if(!key||key.length<32)throw Error("Geen sleutel");
 return createHmac("sha256",key).update("public-callback-v1|"+value).digest("hex");
}
export function newForm(now=Date.now()){
 const nonce=now+"."+randomBytes(16).toString("hex");
 return nonce+"."+digest(nonce);
}
export function websiteNumber(raw:unknown) {
 if(typeof raw!=="string"||raw.length>28||!/^\s*(?:0|\+|31)[0-9 ().-]+$/.test(raw))return null;
 const n=normalizePbxPhone(raw.trim().replace(/^(\+31|0031)\s*\(0\)/,"+31"));
 if(!n||/^\+31/.test(n)&&!target(n)||/^\+(?:800|808|870|878|88[123]|979)/.test(n))return null;
 return n;
}
export function parseWebsiteRequest(v:unknown,now=Date.now()){
 if(!v||typeof v!=="object")return null;
 const {proof,phone,lang,website}=v as Record<string,unknown>;
 if(typeof proof!=="string"||!/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(proof)||website!=="")return null;
 const [time,id,signature]=proof.split(".");
 const age=now-Number(time);
 if(age<1000||age>=3600000||!timingSafeEqual(Buffer.from(signature),Buffer.from(digest(time+"."+id))))return null;
 const number=websiteNumber(phone);
 if(!number||typeof lang!=="string"||!languages.includes(lang))return null;
 return {number,lang,id,callId:"webtaal:"+lang+":"+id};
}
export function requestedLanguage(callId:string){
 const match=/^webtaal:([a-zA-Z-]+):[a-f0-9]{32}$/.exec(callId);
 return match&&languages.includes(match[1])?match[1]:null;
}
export const intakeScope=(type:string,value:string)=>"webtaal-"+type+":"+digest(type+"|"+value).slice(0,32);
