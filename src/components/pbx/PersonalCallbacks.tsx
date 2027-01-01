"use client";
import ClaimCallback from "./ClaimCallback";
import VoiceMessageCard from "./VoiceMessageCard";
import type {VoiceMessage} from "@/lib/pbx/voiceMessage";
import {Belknop, Toestel} from "@/components/pbx/Belknop";
import {useCallback,useEffect,useRef,useState} from "react";
import {PhoneArrowUpRightIcon,XMarkIcon} from "@heroicons/react/24/outline";
import {callbackUpdate} from "./CallbackDialog";

type RequestRow={voiceMessage?:VoiceMessage|null;id:string;updatedAt:string;kind:string;contactName:string|null;phone:string|null;receivedAt:string;notes:string|null};
type Question={token:string;name:string|null;phone:string;called:string;requested:string};
type Item={id:string;general:boolean;assigneeId:string;dueDate:string|null;updatedAt:string;pbxRequests:RequestRow[]};
const endpoint="/api/pbx/requests/personal";
const time=(iso:string)=>new Date(iso).toLocaleString("nl-NL",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});

export default function PersonalCallbacks(){
  const [question,setQuestion]=useState<Question|null>(null);
  const [replyError,setReplyError]=useState("");
  const [later,setLater]=useState("");
  const [count,setCount]=useState(0);
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState<Item[]|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const sequence=useRef({value:0});
  const refresh=useCallback(async()=>{
    if(document.hidden)return;
    const current=++sequence.current.value;
    try{
      const response=await fetch(endpoint+(open?"?details=1":""),{cache:"no-store"});
      if(!response.ok)throw new Error();
      const data=await response.json();
      if(current!==sequence.current.value)return;
      setCount(open?data.tasks.length:data.count);
      if(open)setItems(data.tasks);
      else setQuestion(data.question??null);
    }catch{if(current===sequence.current.value && open)setError("De actuele terugbelverzoeken konden niet worden opgehaald.");}
  },[open]);
  useEffect(()=>{
    const counter=sequence.current;
    const d=dialog.current;
    if(open)d?.showModal();
    void refresh();
    const timer=setInterval(refresh,open?15000:45000);
    window.addEventListener(callbackUpdate,refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      counter.value++;
      d?.close();
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener(callbackUpdate,refresh);
    };
  },[open,refresh]);

  async function complete(item:Item){
    if(busy)return;
    setBusy(true);setError("");
    try{
      const response=await fetch(endpoint,{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:item.id,updatedAt:item.updatedAt,requests:item.pbxRequests.map(r=>({id:r.id,updatedAt:r.updatedAt}))})});
      if(!response.ok)throw new Error();
    }catch{setError("Afronden niet bevestigd. Controleer het actuele verzoek.");}
    finally{setBusy(false);window.dispatchEvent(new Event(callbackUpdate));}
  }
  async function answer(q:Question,done:boolean){
    if(busy)return;
    setBusy(true);setReplyError("");
    try{
      const response=await fetch(endpoint,{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"confirm-call",token:q.token,done})});
      if(!response.ok || !(await response.json()).ok)throw new Error();
      setQuestion(null);
    }catch{setReplyError(q.token);}
    finally{setBusy(false);window.dispatchEvent(new Event(callbackUpdate));}
  }
  function close(){setOpen(false);setItems(null);setError("");}
  return <>
    <div>
    {question && later===question.token && <button type="button" className="mr-1 rounded bg-amber-100 px-2 py-2 text-sm text-amber-950"
      onClick={()=>setLater("")}>Belresultaat</button>}
    {count>0 && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-2 text-sm font-medium text-amber-950 hover:bg-amber-200"
      onClick={()=>setOpen(true)} aria-label={count+" terug te bellen"} title="Terugbelverzoeken">
      <PhoneArrowUpRightIcon className="size-4"/><span className="hidden sm:inline">Terugbellen</span>
      <span aria-live="polite">{count}</span>
    </button>}
    </div>
    {!open && question && later!==question.token && <section key={question.token} aria-label="Terugbelverzoek bevestigen"
      className="order-last mb-2 -ml-20 flex w-full flex-auto flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-gray-900 md:ml-0">
      <div className="min-w-0 flex-1 basis-64 break-words" aria-live="polite">
        <p className="font-semibold">Heb je het terugbelverzoek voor {question.name||question.phone} afgehandeld?</p>
        <p className="text-xs text-gray-700">{question.name && question.phone+" · "}Verzoek van {time(question.requested)} · Je belde {time(question.called)}</p>
        {replyError===question.token && <p role="alert" className="text-red-700">Keuze niet bevestigd. Controleer het verzoek in Telefonie.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="rounded-lg bg-primary px-3 py-2 text-white disabled:opacity-50" onClick={()=>answer(question,true)}>Ja, afgehandeld</button>
        <button type="button" disabled={busy} className="rounded-lg border border-gray-300 bg-white px-3 py-2" onClick={()=>answer(question,false)}>Nog terugbellen</button>
        <button type="button" disabled={busy} className="px-2 py-2 underline" onClick={()=>setLater(question.token)}>Later</button>
      </div>
    </section>}
    {open&&<dialog ref={dialog} onCancel={e=>{e.preventDefault();close();}} aria-labelledby="personal-title"
      className="m-auto max-h-[85dvh] w-[min(31rem,94vw)] rounded-xl bg-white text-gray-900 shadow-xl backdrop:bg-black/40">
      <div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <h2 id="personal-title" className="text-lg font-semibold">Terugbelverzoeken</h2>
        <button aria-label="Sluiten" onClick={close} className="rounded-lg p-2 hover:bg-gray-100"><XMarkIcon className="size-5"/></button>
      </div>
      {error&&<p role="alert" className="px-4 pt-3 text-sm text-red-700">{error}</p>}
      <div className="px-4"><Toestel /></div>
      {!items&&!error&&<p className="p-4">Verzoeken laden…</p>}
      {items?.length===0&&<p role="status" className="p-4">Alle terugbelverzoeken zijn afgehandeld.</p>}
      {items?.map(item=><article key={item.id} className="space-y-2 border-b border-gray-200 p-4 text-sm">
        {item.dueDate&&<p className="font-medium text-amber-900">Terugbellen vóór {time(item.dueDate)}</p>}
        {item.pbxRequests.map(r=><div key={r.id}>
          <div className="flex flex-wrap gap-2 font-semibold">
            {r.contactName&&<span>{r.contactName}</span>}
            {r.phone?<>{r.phone}{!item.general&&<Belknop source="request" id={r.id} phone={r.phone} assigneeId={item.assigneeId}/>}</>:"Nummer ontbreekt"}
          </div>
          <p className="text-xs text-gray-600">{time(r.receivedAt)} · {r.kind==="manual"?(r.notes?.startsWith("Terugbellen in het ")?"Via taalkeuze":"Via een collega"):"Via het keuzemenu"}</p>
          <VoiceMessageCard message={r.voiceMessage}/>
          {r.notes&&<p className="mt-1 whitespace-pre-wrap break-words">{r.notes}</p>}
        </div>)}
        {item.general?<ClaimCallback id={item.id} updatedAt={item.updatedAt}/>:<button type="button" disabled={busy} onClick={()=>complete(item)} className="rounded-lg bg-primary px-3 py-2 font-medium text-white disabled:opacity-50">
          {item.pbxRequests.length>1?"Deze "+item.pbxRequests.length+" oproepen afronden":"Als afgehandeld markeren"}
        </button>}
      </article>)}
    </dialog>}
  </>;
}
