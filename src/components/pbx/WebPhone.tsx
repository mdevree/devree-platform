"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {PhoneIcon,PhoneXMarkIcon,MicrophoneIcon,ArrowTopRightOnSquareIcon} from "@heroicons/react/24/outline";
import PhonePanel from "./PhonePanel";
import {phoneTarget} from "@/lib/pbx/phone";

type Row={key:string;kind:"queue"|"hold";number:string;name:string;until:number;since?:number};
type Contact={id:number;name:string};
type Line={label:string;number?:string;since?:number;test?:boolean};
const access="/api/pbx/phone";
const button="inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-45";
const green=button+" border-primary bg-primary text-white hover:bg-primary-dark";
const errors:Record<string,string>={gone:"De beller is al opgenomen of heeft opgehangen.",limited:"Even wachten met opnieuw bellen.",invalid:"Deze bestemming is niet toegestaan.",blocked:"Deze oproep is niet vrijgegeven.",offline:"Verbinding verbroken. Controleer of er al een ander venster aanstaat."};

function Dossier({number}:{number:string}) {
  const [contact,set]=useState<Contact|null>(null);
  useEffect(()=>{
    if(!/^(\+31|0)\d+$/.test(number))return;
    const c=new AbortController();
    fetch(access,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({number}),signal:c.signal})
      .then(r=>r.ok?r.json():null).then(x=>{if(!c.signal.aborted)set(x);}).catch(()=>{});
    return ()=>c.abort();
  },[number]);
  return contact?.id ? <a href={"/contacten?contactId="+contact.id} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline">{contact.name||"Contact"} <ArrowTopRightOnSquareIcon className="size-4"/></a>:null;
}
export default function WebPhone(){
  const [allowed,setAllowed]=useState(false),[online,setOnline]=useState(false),[joining,setJoining]=useState(false);
  const [watch,setWatch]=useState(false),[rows,setRows]=useState<Row[]>([]),[line,setLine]=useState<Line|null>(null);
  const [error,setError]=useState(""),[number,setNumber]=useState(""),[muted,setMuted]=useState(false);
  const [now,setNow]=useState(0);
  const socket=useRef<WebSocket|null>(null),context=useRef<AudioContext|null>(null),mic=useRef<MediaStream|null>(null);
  const node=useRef<AudioWorkletNode|null>(null),active=useRef(""),armed=useRef(false),epoch=useRef(0);
  const pending=useRef(false);
  const queued=useRef<Set<string>>(new Set());
  const stop=useCallback(()=>{
    epoch.current++;
    armed.current=false;active.current="";
    mic.current?.getTracks().forEach(t=>t.stop());mic.current=null;
    if(node.current){node.current.port.onmessage=null;node.current.disconnect();node.current=null;}
    setMuted(false);setLine(null);
  },[]);
  const disconnect=useCallback((message="")=>{
    pending.current=false;const s=socket.current;socket.current=null;s?.close();
    stop();
    void context.current?.close();context.current=null;
    setOnline(false);setJoining(false);setWatch(false);setRows([]);setError(message);
    queued.current.clear();
  },[stop]);
  useEffect(()=>{
    let alive=true;
    async function check(){
      const r=await fetch(access,{cache:"no-store"}).catch(()=>null);
      if(!alive)return;
      if(r?.ok)setAllowed(true);
      else if(r?.status===401||r?.status===403){disconnect();setAllowed(false);}
    }
    void check();
    const poll=setInterval(check,60000);
    const leave=()=>disconnect();
    window.addEventListener("pagehide",leave);
    return ()=>{alive=false;clearInterval(poll);window.removeEventListener("pagehide",leave);disconnect();};
  },[disconnect]);
  useEffect(()=>{
    if(!online)return;
    const t=setInterval(()=>setNow(Date.now()),500);
    return ()=>clearInterval(t);
  },[online]);
  function chime(){
    const a=context.current;
    if(!a || a.state!=="running" || armed.current)return;
    const o=a.createOscillator(),g=a.createGain();
    o.frequency.value=570;g.gain.setValueAtTime(.055,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+.38);
    o.connect(g);g.connect(a.destination);o.start();o.stop(a.currentTime+.4);
  }
  async function connect(){
    if(socket.current||joining)return;
    setError("");setJoining(true);
    try{
      const ctx=new AudioContext({sampleRate:8000,latencyHint:"interactive"});
      context.current=ctx;
      await ctx.resume();
      await ctx.audioWorklet.addModule("/devree-phone-audio.js");
      if(context.current!==ctx)return;
      const s=new WebSocket("wss://"+location.host+"/webtelefoon/live");
      socket.current=s;
      const timer=window.setTimeout(()=>{if(s===socket.current)disconnect(errors.offline);},12000);
      s.onclose=()=>{clearTimeout(timer);if(socket.current===s)disconnect(errors.offline);};
      s.onmessage=e=>{
        if(s!==socket.current)return;
        const m=JSON.parse(e.data);
        if(m.pcm){
          if(m.id===active.current && node.current){
            const b=Uint8Array.from(atob(m.pcm),x=>x.charCodeAt(0));
            node.current.port.postMessage(b.buffer,[b.buffer]);
          }
          return;
        }
        if(m.state==="online"){clearTimeout(timer);setOnline(true);setJoining(false);setNow(Date.now());}
        if(m.state==="watch"||m.state==="noWatch")setWatch(m.state==="watch");
        if(m.waiting){
          if(m.waiting.some((r:Row)=>!queued.current.has(r.key)))chime();
          queued.current=new Set(m.waiting.map((r:Row)=>r.key));setRows(m.waiting);
        }
        if(m.state==="connecting"){
          if(!armed.current){s.send(JSON.stringify({end:true,id:m.id}));return;}
          active.current=m.id;
        }
        if(m.state==="audio" && active.current===m.id)setLine(v=>v?{...v,since:Date.now()}:null);
        if(m.state==="idle"){pending.current=false;stop();}
        if(errors[m.state]){pending.current=false;stop();setError(errors[m.state]);}
      };
    }catch{disconnect("Webaudio is niet beschikbaar. Probeer Chrome met geluid ingeschakeld.");}
  }
  function end(){
    if(active.current && socket.current?.readyState===WebSocket.OPEN)
      socket.current.send(JSON.stringify({end:true,id:active.current}));
    stop();
  }
  async function start(target:string,row?:Row){
    const s=socket.current,ctx=context.current;
    if(pending.current||armed.current||!online||!s||!ctx)return;
    if(!row && target!=="43" && !phoneTarget(target))return;
    if(!row && target.length===10 && !window.confirm("Bel "+target+" vanaf het 0181-hoofdnummer?"))return;
    const token=++epoch.current;
    armed.current=true;setError("");setLine({label:row?.name||row?.number||(target==="43"?"Echotest":target),number:row?.number??target,test:target==="43"});
    try{
      await ctx.resume();
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if(epoch.current!==token){stream.getTracks().forEach(t=>t.stop());return;}
      mic.current=stream;
      if(row&&!queued.current.has(row.key)){stop();setError(errors.gone);return;}
      const work=new AudioWorkletNode(ctx,"devree-phone",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      node.current=work;
      work.port.onmessage=({data})=>{
        if(epoch.current!==token||!active.current||s.readyState!==WebSocket.OPEN||s.bufferedAmount>24000)return;
        s.send(JSON.stringify({id:active.current,pcm:btoa(String.fromCharCode(...new Uint8Array(data)))}));
      };
      ctx.createMediaStreamSource(stream).connect(work);work.connect(ctx.destination);
      stream.getAudioTracks()[0].onended=()=>{if(token===epoch.current)end();};
      pending.current=true;
      s.send(JSON.stringify(row?{take:row.key}:{dial:target}));
    }catch{
      if(token===epoch.current){pending.current=false;end();setError("Controleer de microfoon en de toestemming van je browser. Er is geen gesprek opgezet.");}
    }
  }
  if(!allowed)return null;
  const target=phoneTarget(number);
  const liveControls = online && line && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 p-4">
        <div className="mr-auto"><strong>{line.label}</strong><p className="text-sm">{line.since?"Audio actief · "+Math.max(0,Math.floor((now-line.since)/1000))+" s":"Microfoon en verbinding starten…"}</p>{line.number&&<Dossier key={line.number} number={line.number}/>}</div>
        <button className={button} disabled={!line.since} aria-pressed={muted} onClick={()=>{mic.current?.getAudioTracks().forEach(t=>t.enabled=muted);setMuted(!muted);}}><MicrophoneIcon className="size-4"/>{muted?"Microfoon aan":"Dempen"}</button>
        <button className={button+" border-red-700 bg-red-700 text-white"} onClick={end}><PhoneXMarkIcon className="size-4"/>Ophangen</button>
      </div>;
  const callers = online && rows.length>0 && <div className="grid gap-3 not-first:mt-2">
        {(["queue","hold"] as const).map(kind=>{
          const items=rows.filter(r=>r.kind===kind);
          if (!items.length) return null;
          return <div key={kind} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <h3 className="mb-1 text-sm font-semibold">{kind==="hold"?"In de wacht bij de balie":"Nieuwe bellers"} · {items.length}</h3>
            {items.map(r=><div key={r.key} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3">
              <div><strong>{r.name||r.number}</strong><p className="text-sm text-gray-600">{r.name?r.number+" · ":""}{r.since?"Wacht "+Math.max(0,Math.floor(now/1000-r.since))+" s":r.until?Math.max(0,Math.ceil(r.until-now/1000))+" s over":"Wacht op de balie"}</p><Dossier number={r.number}/></div>
              <button className={green} disabled={!!line} onClick={()=>start("",r)}>{kind==="hold"?"Overnemen":"Opnemen"}</button>
            </div>)}
          </div>;
        })}
      </div>;
  return <PhonePanel title="Webtelefoon" icon={<PhoneIcon className="size-4"/>} order="order-1"
    connected={online && watch}
    warning={error || (online && !watch ? "Verbonden. De wachtstatus van de balie is nog niet bevestigd." : "")}
    count={rows.length} countLabel={rows.length===1?"beschikbare oproep":"beschikbare oproepen"}
    liveControls={liveControls} callers={callers}>
    <div className={line?"mt-3 flex flex-wrap items-center gap-3":"flex flex-wrap items-center gap-3"}>
        <div className="mr-auto"><h2 className="font-semibold text-gray-950">Webtelefoon</h2>
          <p role="status" className="text-sm text-gray-600">{online?(watch?"Verbonden · De Vree":"Verbonden · wachtknop wordt gecontroleerd"):joining?"Verbinden…":"Open de lijn om oproepen te zien en te bellen."}</p></div>
      {online?<button className={button} disabled={!!line} onClick={()=>disconnect()}>Lijn sluiten</button>:<button className={green} disabled={joining} onClick={connect}>Lijn openen</button>}
    </div>
    {error&&<p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
    {online&&<>
      {!line&&<form className="mt-4 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();if(target)void start(target);}}>
        <input aria-label="Telefoonnummer" autoComplete="off" type="tel" className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" placeholder="Nederlands nummer of 201 / 202" value={number} maxLength={26} onChange={e=>setNumber(e.target.value)}/>
        <button className={green} disabled={!target}>Bellen</button>
        <button type="button" className={button} onClick={()=>start("43")}>Echotest</button>
      </form>}
      <p className="mt-3 text-xs text-gray-600">Inklappen kan tijdens het bellen. Laat dit tabblad open en blijf op Telefonie. Geen noodoproepen of betaalnummers. Gebruik bij storing de Voys-lijn.</p>
    </>}
  </PhonePanel>;
}
