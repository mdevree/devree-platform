"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {PhoneIcon} from "@heroicons/react/24/outline";

type Caller = {key:string; number:string; name:string; until:number};
type Connection = "closed" | "connecting" | "open";
const action="rounded-lg bg-primary px-4 py-2 font-medium text-white hover:bg-primary-dark disabled:opacity-50";
const offline="Verbinding verbroken. Controleer de Cisco en open de wachtrij opnieuw.";

export default function DeskQueue(){
  const [allowed,setAllowed]=useState(false);
  const [status,setStatus]=useState<Connection>("closed");
  const [rows,setRows]=useState<Caller[]>([]);
  const [priority,setPriority]=useState<string|null>(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(0);
  const socket=useRef<WebSocket|null>(null);
  const last=useRef(0);
  const pending=useRef(0);
  const selection=useRef('');
  const close=useCallback((reason="")=>{
    const s=socket.current;
    socket.current=null;
    s?.close();
    pending.current=0;
    setStatus("closed");setRows([]);setPriority(null);setBusy(false);setNotice(reason);
  },[]);
  useEffect(()=>{
    let live=true;
    async function check(){
      const r=await fetch("/api/pbx/phone?desk=1",{cache:"no-store"}).catch(()=>null);
      if(!live)return;
      if(r?.status===204)setAllowed(true);
      else if(r?.status===401 || r?.status===403){close();setAllowed(false);}
    }
    const leave=()=>close();
    window.addEventListener("pagehide",leave);
    void check();
    const id=setInterval(check,60000);
    return ()=>{live=false;clearInterval(id);window.removeEventListener("pagehide",leave);close();};
  },[close]);
  useEffect(()=>{
    if(status==="closed")return;
    const id=setInterval(()=>{
      const stamp=Date.now();
      if(stamp-last.current>10000){close(offline);return;}
      if(pending.current && stamp-pending.current>3500)close("Geen bevestiging ontvangen. Controleer toestel 202.");
      setNow(stamp);
    },500);
    return ()=>clearInterval(id);
  },[status,close]);

  function open(){
    if(socket.current)return;
    const s=new WebSocket("wss://"+location.host+"/webtelefoon/balie");
    socket.current=s;last.current=Date.now();
    setNotice("");setStatus("connecting");
    s.onclose=()=>{if(s===socket.current)close(offline);};
    s.onmessage=e=>{
      if(s!==socket.current)return;
      const data=JSON.parse(e.data);
      last.current=Date.now();
      if(data.deskError && data.deskError===selection.current){
        pending.current=0;setBusy(false);
        setNotice("Deze oproep is niet meer beschikbaar. Controleer de actuele lijst.");
      }
      if(Array.isArray(data.deskRows)){
        setStatus("open");setNow(Date.now());setRows(data.deskRows);
        setPriority(data.ringing??null);
        if(data.ringing===selection.current){pending.current=0;setBusy(false);setNotice("");}
      }
    };
  }
  function select(key:string){
    const s=socket.current;
    if(!s || s.readyState!==WebSocket.OPEN || pending.current || priority===key)return;
    selection.current=key;pending.current=now;setBusy(true);setNotice("");
    s.send(JSON.stringify({deskTake:key}));
  }
  if(!allowed)return null;
  const connected=status==="open";
  const first=rows.find(row=>row.key===priority)??rows[0];
  return <section aria-label="Baliewachtrij" className="mb-5 rounded-xl border border-emerald-200 bg-white p-5 text-sm shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold"><PhoneIcon className="size-5 text-primary"/>Balie · Cisco 202</h2>
        <p className="mt-1 text-slate-600">{connected?"Zodra de balie ophangt, gaat lijn 3 vanzelf over.":"Bekijk wie er wacht en kies wie als volgende aan de beurt is."}</p>
      </div>
      <button type="button" className={status==="closed"?action:"rounded-lg border px-4 py-2"} onClick={()=>status==="closed"?open():close()}>
        {connected?"Wachtrij sluiten":status==="connecting"?"Verbinden annuleren":"Wachtrij openen"}
      </button>
    </div>
    <div role="status" aria-live="polite">
      {notice && <p className="mt-3 text-amber-800">{notice}</p>}
      {connected && <p className="mt-3 font-medium">{rows.length===0?"Geen nieuwe wachtenden op 010":rows.length===1?"1 beller wacht":rows.length+" bellers wachten"}</p>}
    </div>
    {[...rows].sort((a,b)=>Number(b.key===priority)-Number(a.key===priority)).map(row=><div key={row.key} className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
      <div><strong>{row.name||row.number}</strong>{row.name && <span> · {row.number}</span>}
        <p className="text-xs text-slate-600">Nog {Math.max(0,Math.ceil(row.until-now/1000))} s voor het menu</p>
      </div>
      <button type="button" className={action} disabled={priority===row.key||busy||row.until*1000-now<1300} onClick={()=>select(row.key)}>{priority===row.key?"Als volgende gekozen":"Als volgende"}</button>
    </div>)}
    {connected && <p className="mt-3 text-xs text-slate-600" role="status">{first?"Als volgende op lijn 3 · "+(first.name||first.number)+". De Mac kan een wachtende beller ook direct opnemen.":"De eerste beller komt automatisch aan de beurt. Je hoeft niets aan te klikken."}</p>}
  </section>;
}
