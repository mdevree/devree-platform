import {websiteNumber} from "./websiteCallback";
import {languages} from "./taallink";

type Result={id:number;isPublished:boolean;fields:{all:Record<string,unknown>}};
type Search={total:number|string;contacts:Record<string,Result>};
type Api=(path:string,method?:"GET"|"POST"|"PATCH",data?:Record<string,string>)=>Promise<unknown>;

export function contactQuery(phone:string) {
 const tail=phone.replace(/\D/g,"").slice(-8).split("").join("%");
 const q=new URLSearchParams({"where[0][expr]":"orX",limit:"40"});
 ["phone","mobile"].forEach((col,i)=>{
  const k="where[0][val]["+i+"]";
  q.set(k+"[col]",col);q.set(k+"[expr]","like");q.set(k+"[val]","%"+tail+"%");
 });
 return "?"+q;
}
function matches(row:Result,number:string) {
 const f=row.fields.all;
 if(!Object.hasOwn(f,"phone")||!Object.hasOwn(f,"mobile")||!Number.isSafeInteger(row.id)||row.id<=0)throw Error("incomplete");
 return [f.phone,f.mobile].some(n=>websiteNumber(n)===number);
}

export async function saveLanguage(api:Api,number:string,lang:string,chosen:number|null,reserveNew:()=>Promise<void>){
 if(!languages.includes(lang)||websiteNumber(number)!==number)throw Error("invalid");
 const result=await api(contactQuery(number)) as Search;
 const hits=Object.values(result.contacts);
 if(!/^\d+$/.test(String(result.total))||hits.length!==Number(result.total))throw Error("incomplete");
 const exact=hits.filter(row=>matches(row,number));
 if(!chosen&&exact.length>1)throw Error("multiple");
 if(chosen&&!exact.some(row=>row.id===chosen))throw Error("mismatch");
 let id=chosen||exact[0]?.id;
 const read=async()=>{
  const row=(await api("/"+id) as {contact:Result}).contact;
  if(row.id!==id||row.isPublished!==true||!matches(row,number)||!Object.hasOwn(row.fields.all,"preferred_locale"))throw Error("mismatch");
  return row.fields.all;
 };
 // Do not create a second card if an earlier POST may have reached Mautic.
 if(!id){
  if(hits.length)throw Error("mismatch");
  await reserveNew();
  const field=number.startsWith("+316")?"mobile":"phone";
  const created=await api("/new","POST",{[field]:number,preferred_locale:lang});
  id=(created as {contact:Result}).contact.id;
  if(!Number.isSafeInteger(id)||id<1)throw Error("incomplete");
 }else if((await read()).preferred_locale!==lang){
  await api("/"+id+"/edit","PATCH",{preferred_locale:lang});
 }
 const f=await read();
 if(f.preferred_locale!==lang)throw Error("verify");
 const name=[f.firstname,f.lastname].filter(x=>typeof x==="string").join(" ").trim();
 return {id,name};
}
