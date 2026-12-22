"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
export default function ImportPanel(){
 const router=useRouter();
 const [text,setText]=useState(""),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 async function run(save:boolean){
   setBusy(true);setMsg("");
   try{
     const r=await fetch("/api/realworks-biedingen?mode="+(save?"save":"preview"),{method:"POST",headers:{"Content-Type":"application/json"},body:text});
     const d=await r.json();
     if(!r.ok){setMsg(d.error||"Controleer de toegangsrechten en de gegevens.");setReady(false);return}
     setMsg((save?d.saved+" opgeslagen. ":"")+d.total+" gelezen, "+d.linked+" gekoppeld, "+d.review+" te controleren, "+d.duplicate+" al aanwezig.");
     setReady(!save&&d.total>d.duplicate);
     if(save){setText("");router.refresh()}
   }catch{setReady(false);setMsg("Geen bevestiging ontvangen. Controleer eerst het overzicht.")}
   finally{setBusy(false)}
 }
 return <details className="rounded-xl bg-white border p-4">
  <summary className="cursor-pointer font-semibold">Gecontroleerde import</summary>
  <label className="block my-3">Realworks-selectie in platformformaat (maximaal 100 regels)
  <textarea className="mt-2 block w-full rounded border p-2" value={text} spellCheck={false} autoComplete="off" disabled={busy}
     onChange={e=>{setReady(false);setText(e.target.value);setMsg("")}}/></label>
  <button className="rounded bg-primary px-4 py-2 text-white disabled:opacity-50" disabled={busy||!text} onClick={()=>run(ready)}>{ready?"Selectie opslaan":"Selectie controleren"}</button>
  <p role="status" className="mt-2">{msg}</p>
 </details>
}
