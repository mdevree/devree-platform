"use client";
import {useEffect,useState,useSyncExternalStore} from "react";
import {normalizePbxPhone} from "@/lib/pbx/core";
import {target,type Device} from "@/lib/pbx/terugbellen";
const url="/api/pbx/terugbellen";
let device:Device|"off"|null=null;
let testRequest:string|null=null;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
function update(value:typeof device,probe:string|null=null){testRequest=probe;device=value;listeners.forEach(f=>f());}
function useDevice(){
  useSyncExternalStore(subscribe,()=>String(device)+":"+(testRequest??""),()=> "null:");
  return device;
}
function post(body:object){return fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}
let version=0;
export function Toestel(){
  const current=useDevice();
  const [error,setError]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    async function refresh(){
      const seq=++version;
      try{
        const res=await fetch(url,{cache:"no-store"});
        const data=await res.json();
        if(seq===version)update(res.ok?data.device:"off",res.ok?data.probe:null);
      }catch{if(seq===version)update(null);}
    }
    void refresh();
    window.addEventListener("focus",refresh);
    return ()=>window.removeEventListener("focus",refresh);
  },[]);
  async function save(value:string){
    version++;
    setBusy(true);setError(false);
    try{
      const res=await post({save:value});
      if(!res.ok)throw Error();
      const data=await res.json();
      version++;update(data.device);
    }catch{setError(true);}
    finally{setBusy(false);}
  }
  if(!current||current==="off")return null;
  return <div className="my-3 flex flex-wrap items-center gap-2 text-sm text-gray-700">
    <label>Terugbellen via {current==="auto"?<strong>Zoiper 201 · offline via Voys 602</strong>:
      <select className="rounded border border-gray-300 bg-white px-2 py-1" value={current} disabled={busy} onChange={e=>void save(e.target.value)}>
        <option value="balie">Cisco balie</option><option value="mobiel">Mijn Voys-app</option>
      </select>}</label>
    <span className="text-xs">{current==="balie"?"Neem de Cisco op om de klant te bellen.":current==="mobiel"?"Neem op en toets 1 om de klant te bellen.":"Neem zelf op. Alleen in de Voys-app toets je daarna 1."}</span>
    {error&&<span role="alert">Keuze niet opgeslagen.</span>}
  </div>;
}
export function Belknop({source,id,phone}:{source:"request"|"call";id:string;phone:string}){
  const current=useDevice();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const own=["+31103076134","+31181611919"].includes(normalizePbxPhone(phone)??"");
  const [used,setUsed]=useState(false);
  const probe=current==="auto" && source==="request" && testRequest===id && normalizePbxPhone(phone)==="+31103076134";
  if(!target(phone)&&!probe)return <span className="block text-sm">
    <button type="button" disabled className="font-medium text-gray-500">Terugbellen</button>
    <span className="ml-2 text-xs text-gray-600">{own?"Eigen kantoornummer · geblokkeerd om een bellus te voorkomen.":"Dit nummer is niet bereikbaar via de centrale."}</span>
  </span>;
  if(!current||current==="off")return source==="request"?<a className="text-primary underline" href={"tel:"+phone}>Via dit apparaat bellen</a>:null;
  async function call(){
    setBusy(true);setMessage("Verbinding met de centrale…");
    try{
      const start=await post({id,source,visible:phone,device:current,probe});
      const result=await start.json();
      if(!start.ok){setMessage(result?.error||"Niet gestart.");return;}
      if(probe)setUsed(true);
      for(let i=0;i<13;i++){
        await new Promise(resolve=>setTimeout(resolve,1000));
        const res=await fetch(url+"?id="+result.id,{cache:"no-store"});
        if(!res.ok)break;
        const {state,via}=await res.json();
        if(state==="started"){
          setMessage(via==="202"?"Neem de Cisco op.":via==="201"?"Neem op in Zoiper.":"Neem op in je Voys-app en toets 1.");return;
        }
        if(state==="busy"||state==="offline"||state==="refused"||state==="expired"){
          setMessage(state==="busy"?"Toestel of lijnen bezet.":"Niet gestart. Controleer je toestelkeuze.");return;
        }
      }
      setMessage("Geen bevestiging. Controleer je toestel voor je opnieuw belt.");
    }catch{setMessage("Status onbekend. Controleer je toestel.");}
    finally{setBusy(false);}
  }
  return <span className="block text-sm">
    <button type="button" disabled={busy||used} onClick={()=>void call()} className="text-primary underline underline-offset-2 disabled:opacity-50">{probe?"Terugbellen · proef 010":"Terugbellen"}</button>
    {probe&&<span className="block text-xs">Eenmalig via Voys naar de echte wachtrij en balie.</span>}
    {message&&<span className="block max-w-56 whitespace-normal text-xs font-normal" role="status">{message}</span>}
  </span>;
}
