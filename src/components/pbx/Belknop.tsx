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
  return <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 border-primary pl-3 text-sm text-gray-700">
    {current==="auto"?<div>
      <p className="font-medium text-gray-900">Terugbellen via Groundwire (204)</p>
      <p>Als Groundwire offline is, gebruikt de centrale Zoiper (201). Zijn beide offline, dan belt ze je Voys-app (602). Alleen daar toets je na opnemen een 1.</p>
      <p>Bel *78 in Groundwire voor Niet storen en *79 om weer bereikbaar te zijn. Niet storen blokkeert ook de terugbelknop.</p>
    </div>:<>
      <label>Terugbellen via{" "}
        <select className="rounded border border-gray-300 bg-white px-2 py-1" value={current} disabled={busy} onChange={e=>void save(e.target.value)}>
          <option value="balie">Cisco balie</option><option value="mobiel">Mijn Voys-app</option>
        </select>
      </label>
      <span>{current==="balie"?"Neem de Cisco op om de klant te bellen.":"Neem op in je Voys-app en toets 1 om de klant te bellen."}</span>
    </>}
    {error&&<span role="alert">Keuze niet opgeslagen.</span>}
  </div>;
}
export function Belknop({source,id,phone,assigneeId}:{assigneeId?:string;source:"request"|"call";id:string;phone:string}){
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
    setBusy(true);setMessage("De centrale kiest je toestel…");
    try{
      const start=await post({id,source,assigneeId,visible:phone,device:current,probe});
      const result=await start.json();
      if(!start.ok){setMessage(result?.error||"Niet gestart.");return;}
      if(probe)setUsed(true);
      for(let i=0;i<13;i++){
        await new Promise(resolve=>setTimeout(resolve,1000));
        const res=await fetch(url+"?id="+result.id,{cache:"no-store"});
        if(!res.ok)break;
        const {state,via}=await res.json();
        if(state==="started"){
          const time=new Date().toLocaleTimeString("nl-NL",{hour:"2-digit",minute:"2-digit"});
          if(via==="204")setMessage(time+" · Belpoging via Groundwire (204). Neem op om de klant te bellen.");
          else if(via==="201")setMessage(time+" · Belpoging via Zoiper (201). Neem op om de klant te bellen.");
          else if(via==="202")setMessage(time+" · Belpoging via de Cisco. Neem op om de klant te bellen.");
          else if(["602","604","605"].includes(via))setMessage(time+" · Belpoging via Voys ("+via+"). Neem op en toets 1 om de klant te bellen.");
          else setMessage("Belpoging gestart. Controleer je toestel.");
          return;
        }
        if(state==="offline"){
          const hint=current==="auto"?"Controleer je bereikbaarheid en de centrale stand Niet storen. Met *79 zet je die stand uit.":current==="mobiel"?"Controleer je beschikbaarheid in de Voys-app.":"Controleer de Cisco of kies je Voys-app.";
          setMessage("Je toestel was niet bereikbaar. "+hint+" De klant is niet gebeld.");return;
        }
        if(state==="busy"){setMessage("De centrale is bezet of je hebt net al gebeld. Probeer het straks opnieuw.");return;}
        if(state==="expired"){setMessage("De opdracht is verlopen. Er is geen oproep gestart.");return;}
        if(state==="refused"){setMessage("De centrale heeft deze belopdracht geweigerd. De klant is niet gebeld.");return;}
      }
      setMessage("Geen bevestiging. Controleer je toestel voor je opnieuw belt.");
    }catch{setMessage("Status onbekend. Controleer je toestel.");}
    finally{setBusy(false);}
  }
  return <span className="block text-sm">
    <button type="button" disabled={busy||used} onClick={()=>void call()} className="text-primary underline underline-offset-2 disabled:opacity-50">{probe?"Terugbellen · proef 010":"Terugbellen"}</button>
    {probe&&<span className="block text-xs">Eenmalig via Voys naar de echte wachtrij en balie.</span>}
    {message&&<span className="block max-w-xs whitespace-normal text-xs font-normal" role="status">{message}</span>}
  </span>;
}
