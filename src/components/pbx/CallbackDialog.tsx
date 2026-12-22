"use client";
import {useEffect,useRef,useState} from "react";
import {XMarkIcon} from "@heroicons/react/24/outline";

type Task={id:string;status:string;assignee:{name:string};dueDate:string|null};
type Options={related:boolean;users:{id:string;name:string}[];phone:string;dueDate:string;task:Task|null};
export type Incoming={id:string;callerNumber:string;contactName?:string|null;timestamp:string};
export const callbackUpdate="telefonie:terugbelverzoeken";
function localTime(value:string) {
  const d=new Date(value);
  return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

export default function CallbackDialog({call,close}:{call:Incoming;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const sending=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [options,setOptions]=useState<Options|null>(null);
  const [saved,setSaved]=useState(false);
  const url="/api/calls/"+encodeURIComponent(call.id)+"/callback";
  useEffect(()=>{
    const d=dialog.current!;
    const controller=new AbortController();
    d.showModal();
    fetch(url,{cache:"no-store",signal:controller.signal}).then(async r=>{
      const data=await r.json();
      if(!r.ok)throw new Error(data.error);
      if(!controller.signal.aborted)setOptions(data);
    }).catch(()=>{if(!controller.signal.aborted)setError("De oproep kon niet worden geladen. Sluit dit venster en probeer opnieuw.");});
    return ()=>{controller.abort();d.close();};
  },[url]);
  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(sending.current||!options||options.task)return;
    const fields=new FormData(event.currentTarget);
    const due=new Date(String(fields.get("due")));
    if(!Number.isFinite(+due)||+due<=Date.now()){setError("Kies een tijdstip in de toekomst.");return;}
    sending.current=true;setBusy(true);setError("");
    try{
      const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({phone:options.phone,assigneeId:fields.get("employee"),note:fields.get("note"),dueDate:due.toISOString()})});
      const data=await r.json();
      if(!r.ok || !data.task){setError(data.error||"Controleer het verzoek onder PBX-opvang.");return;}
      setSaved(!data.existing);
      setOptions({...options,task:data.task});
      window.dispatchEvent(new Event(callbackUpdate));
    } catch {setError("Geen bevestiging ontvangen. Je kunt opnieuw proberen zonder een dubbel verzoek aan te maken.");}
    finally{sending.current=false;setBusy(false);}
  }
  const task=options?.task;
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)close();}}
    aria-labelledby="callback-title" className="m-auto w-[min(28rem,94vw)] rounded-xl border border-gray-200 bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/40">
    <div className="flex items-center justify-between gap-2">
      <h2 id="callback-title" className="text-lg font-semibold">Terugbelverzoek</h2>
      <button type="button" aria-label="Sluiten" disabled={busy} onClick={close} className="rounded-lg p-2 hover:bg-gray-100"><XMarkIcon className="size-5"/></button>
    </div>
    <p className="mt-1 text-sm text-gray-600">{call.contactName && call.contactName+" · "}{options?.phone||call.callerNumber}</p>
    <p className="text-xs text-gray-500">Inkomend op {new Date(call.timestamp).toLocaleString("nl-NL")}</p>
    {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {!options&&!error&&<p role="status" className="mt-4 text-sm">Medewerkers laden…</p>}
    {task?<div role="status" className="mt-4 space-y-2 rounded-lg bg-emerald-50 p-4 text-sm text-primary">
      <strong>{saved?"Toegewezen aan "+task.assignee.name:"Al aangemaakt voor "+task.assignee.name}</strong>
      <p>{task.status==="afgerond"?"Afgerond":task.dueDate?"Uiterlijk "+new Date(task.dueDate).toLocaleString("nl-NL"):"Open"}</p>
      <p>Je vindt dit verzoek onder Telefonie → PBX-opvang.</p>
      <button className="rounded-lg bg-primary px-4 py-2 font-medium text-white" onClick={close}>Gereed</button>
    </div>:options&&<form className="mt-5 space-y-4 text-sm" onSubmit={submit}>
      {options.related && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">Er staat al een ander verzoek open voor dit nummer. Controleer PBX-opvang of maak alleen voor een ander onderwerp een nieuw verzoek.</p>}
      <label className="block font-medium">Wie belt terug?
        <select name="employee" required defaultValue="" className="mt-1 block w-full rounded-lg border border-gray-300 p-2">
          <option value="" disabled>Kies een medewerker</option>
          {options.users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </label>
      <label className="block font-medium">Uiterlijk terugbellen
        <input name="due" type="datetime-local" required defaultValue={localTime(options.dueDate)} className="mt-1 block w-full rounded-lg border border-gray-300 p-2"/>
      </label>
      <label className="block font-medium">Notitie voor de medewerker
        <textarea name="note" maxLength={2000} rows={3} className="mt-1 block w-full rounded-lg border border-gray-300 p-2" placeholder="Waarover wil de beller worden teruggebeld?"/>
      </label>
      <p className="text-xs text-gray-600">Alleen de gekozen medewerker krijgt de melding. Collega’s kunnen de notitie lezen bij Telefonie, de taak en het gekoppelde contact. De beller krijgt geen bericht.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={close} className="rounded-lg border border-gray-300 px-3 py-2">Annuleren</button>
        <button disabled={busy} className="rounded-lg bg-primary px-3 py-2 font-medium text-white disabled:opacity-50">{busy?"Opslaan…":"Verzoek aanmaken"}</button>
      </div>
    </form>}
  </dialog>;
}
