"use client";
import ClaimCallback from "./ClaimCallback";
import VoiceMessageCard from "./VoiceMessageCard";
import type {VoiceMessage} from "@/lib/pbx/voiceMessage";
import {Belknop} from "@/components/pbx/Belknop";
import { useCallback, useEffect, useState } from "react";
import { AdjustmentsHorizontalIcon } from "@heroicons/react/24/outline";
import { callbackUpdate } from "./CallbackDialog";
import PhonePanel from "./PhonePanel";
import type { PbxConfig } from "@/lib/pbx/core";
import PhoneCards from "@/components/pbx/PhoneCards";
import type { PhoneCards as Options } from "@/lib/pbx/phoneCards";
type User = { id:string; name:string };
type Row = {canDial:boolean;canClaim:boolean;voiceMessage?:VoiceMessage|null; webLanguage?:string|null;languageSaved?:boolean;canSaveLanguage?:boolean; phoneCards?:Options; id:string; taskId:string|null; kind:string; phone:string|null; receivedAt:string; contactId:number|null; contactName:string|null; notes:string|null; consentAt:string|null; conversationId:string|null; recordingHash:string|null; recordingDeletedAt:string|null; task:{updatedAt:string;status:string;dueDate:string|null;assigneeId:string;assignee:User}|null; messages:{status:string;delivery:string|null;error:string|null}[] };
type ConfigResponse = {
  agenda:{unavailable:boolean;blockedUntil:number|null;blocks:number;next:number|null}|null;
  latestUpdate:number|null;
  config:PbxConfig; effectiveMode:"available"|"away"|"busy"|"unknown"|"closed"; heartbeat:{checkedAt:string;appliedVersion:number;pending:number;audioReady:boolean;storageReady:boolean;asteriskReady:boolean;testRouteOnly:boolean}|null };
const statusLabels:Record<string,string>={open:"Open",bezig:"In behandeling",wacht_op_klant:"Wacht op klant",afgerond:"Afgerond"};
const messageLabels:Record<string,string>={pending:"Wacht op verzending",sending:"Verzenden",sent:"Verzonden aan provider",uncertain:"Uitkomst onzeker — controleer WhatsApp",failed:"Mislukt",DELIVERED:"Afgeleverd",READ:"Gelezen"};
function localInput(iso:string|null) { if (!iso) return ""; const d=new Date(iso); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16); }
const field="min-w-0 max-w-full rounded border border-gray-300 px-2 py-1.5 text-sm";
const choice = (active:boolean) => "rounded-lg border px-3 py-2 text-sm font-medium "+(active ? "border-primary bg-primary text-white" : "border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50");
const showTime = (input:number|string) => new Date(input).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
export default function PbxReception({focus=null,open=false}:{focus?:string|null;open?:boolean}) {
  const [data,setData]=useState<ConfigResponse|null>(null),[rows,setRows]=useState<Row[]>([]),[users,setUsers]=useState<User[]>([]);
  const [tab,setTab]=useState("active"),[page,setPage]=useState(1),[total,setTotal]=useState(0),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [loadError,setLoadError]=useState("");
  const [until,setUntil]=useState(""),[closed,setClosed]=useState(""),[owner,setOwner]=useState<string|null>(null);
  const load=useCallback(async()=>{
    try {
      const [c,r,u]=await Promise.all([fetch('/api/pbx/config'),fetch(`/api/pbx/requests?status=${tab}&page=${page}${focus?"&verzoek="+encodeURIComponent(focus):""}`),fetch('/api/users')]);
      if (!c.ok||!r.ok||!u.ok) throw new Error("PBX-gegevens konden niet worden geladen");
      const [config,result,team]=await Promise.all([c.json(),r.json(),u.json()]);
      setData(config);setRows(result.rows);setTotal(result.total);setUsers(team.users);setLoadError("");
    } catch(e) {setLoadError(e instanceof Error?e.message:"Laden mislukt");}
  },[tab,page,focus]);
  useEffect(()=>{
    const refresh=()=>void load();
    refresh();
    const t=setInterval(refresh,15000);
    window.addEventListener(callbackUpdate,refresh);
    return ()=>{clearInterval(t);window.removeEventListener(callbackUpdate,refresh);};
  },[load]);
  async function mutate(url:string,body:object) {
    setBusy(true);setError("");
    try {const r=await fetch(url,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(!r.ok)throw new Error((await r.json().catch(()=>null))?.error||"Opslaan mislukt");if(url.startsWith("/api/pbx/requests/"))window.dispatchEvent(new Event(callbackUpdate));else await load();}
    catch(e){setError(e instanceof Error?e.message:"Opslaan mislukt");}finally{setBusy(false);}
  }
  async function saveLanguage(r:Row) {
    setBusy(true);setError("");
    try {
      const result=await fetch("/api/pbx/requests/"+r.id+"/voorkeur",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({confirmed:true,contactId:r.contactId})});
      if(!result.ok)throw Error((await result.json().catch(()=>null))?.error||"Controleer de contactkaart.");
      await load();
    }catch(e){setError(e instanceof Error?e.message:"Taal opslaan mislukt");}finally{setBusy(false);}
  }
  const hb=data?.heartbeat;
  const healthy=hb&&Date.now()-Date.parse(hb.checkedAt)<90000&&hb.audioReady&&hb.storageReady&&hb.asteriskReady&&hb.appliedVersion===data?.config.version;
  const groups=new Map<string,Row[]>();for(const row of rows){const key=row.taskId||row.id;groups.set(key,[...(groups.get(key)||[]),row]);}
  const warning = error || loadError || (data && !healthy
    ? hb && hb.appliedVersion !== data.config.version ? "Nieuwe stand nog niet bevestigd" : "Controleer de verbinding met de centrale"
    : data?.agenda?.unavailable ? "Agenda niet beschikbaar" : "");
  return <PhonePanel initiallyOpen={!!focus||open} title="PBX-opvang" icon={<AdjustmentsHorizontalIcon className="size-4"/>} order="order-3"
    warning={warning} count={tab==="active" ? total : 0} countLabel={total===1?"oproep om terug te bellen":"oproepen om terug te bellen"}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">PBX-opvang</h2><span className={`rounded-full px-3 py-1 text-sm ${healthy?'bg-green-50 text-green-800':'bg-amber-50 text-amber-800'}`}>{healthy?"PBX verbonden":hb&&hb.appliedVersion!==data?.config.version?"Nieuwe stand nog niet bevestigd":"PBX controleren"}{hb ? hb.pending>0 && ` · Nog te synchroniseren: ${hb.pending}` : " · nog geen terugmelding"}</span></div>
    {(error||loadError)&&<p role="alert" className="my-3 text-sm text-red-700">{error||loadError}</p>}
    {data&&<>
      <div className="mt-4 space-y-3">
        <p className="text-sm font-medium" aria-live="polite">
          Planning 010 en 0181 · {({closed:"Gesloten · keuzemenu met uitzondering voor recente terugbellers op 0181",away:"Buiten de deur · direct keuzemenu",busy:"Afspraak · direct keuzemenu",unknown:"Agenda niet beschikbaar · direct keuzemenu",available:"Wachtrij open · bellers kunnen blijven wachten"})[data.effectiveMode] ?? "Stand controleren"}
        </p>
        <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Bezetting 010 en 0181">
          {([["available","Normale bezetting"],["solo","Alleen Melvin"]] as const).map(([mode,label])=>
            <button type="button" key={mode} disabled={busy} aria-pressed={data.config.mode===mode}
              className={choice(data.config.mode===mode)}
              onClick={()=>mutate('/api/pbx/config',{...data.config,mode,awayUntil:null})}>{label}</button>)}
          <label className="flex flex-col gap-1 text-xs">Buiten de deur tot
            <input aria-label="Eindtijd buiten de deur" type="datetime-local" className={field} value={until} onChange={e=>setUntil(e.target.value)}/>
          </label>
          <button type="button" disabled={busy||!until} aria-pressed={data.config.mode==="away"} className={choice(data.config.mode==="away")}
            onClick={()=>mutate('/api/pbx/config',{...data.config,mode:'away',awayUntil:new Date(until).toISOString()})}>Buiten de deur</button>
        </div>
        {data.config.awayUntil&&<p className="text-sm">Tot {showTime(data.config.awayUntil)} direct naar het keuzemenu. Daarna geldt de dagplanning.</p>}
        <div className="text-sm text-gray-600">
          <p>In de stand ‘Alleen Melvin’ gaan beide lijnen tijdens definitieve Realworks-afspraken direct naar het menu. Reistijd telt alleen mee als die apart is ingepland. Om middernacht vervalt deze stand.</p>
          {data.agenda && (data.agenda.unavailable
            ? <p role="alert" className="text-amber-800">Controleer de agenda. Bij een onleesbare agenda geldt het keuzemenu.</p>
            : <><p>Vandaag · {data.agenda.blocks} tijdvakken met opvang{data.agenda.blockedUntil ? " · afspraak tot "+showTime(data.agenda.blockedUntil) : data.agenda.next ? " · volgend tijdvak vanaf "+showTime(data.agenda.next) : ""}.</p>
              <p className="text-amber-800">{data.latestUpdate ? "Laatste wijziging van een agendaregel in het platform op "+showTime(data.latestUpdate)+"." : "Geen afspraken voor vandaag ontvangen."} Open de dag in Realworks na wijzigingen. Ontbrekende afspraken tellen niet mee.</p></>)}
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer">Openingstijden, feestdagen en opvolging</summary>
        <p className="my-2 text-gray-600">Ma–vr 09.00–17.30 · za 10.00–13.00 · zo gesloten. Voor 010 en 0181 via de PBX geldt dezelfde planning. Belt iemand binnen 30 minuten terug naar 0181 nadat Melvin zelf vanuit Groundwire of Zoiper heeft gebeld? Dan gaat eerst Groundwire over, of Zoiper als Groundwire offline is. Na maximaal 15 seconden gaat het gewone belplan verder. Bij Niet storen, een afspraak of Buiten de deur geldt direct het gewone belplan.</p>
        <p className="my-2 text-gray-600">Bij een open wachtrij hoort de beller muziek. Na 30 seconden en daarna iedere minuut biedt Marleen aan om terug te bellen. Met toets 1 kan de beller dat op elk moment aanvragen. Wie niets kiest, houdt zijn plek in de wachtrij.</p>
        <p className="my-2 text-gray-600">In het keuzemenu kan de beller met toets 2 een bezichtigingsvraag inspreken. Die staat bij Terugbellen. Een WhatsApp-bevestiging volgt alleen na een aparte keuze van de beller.</p>
        <p className="my-2 text-gray-600">Zodra de balie vrij is, gaat de Cisco over voor de volgende beller. Neem op met de knipperende Balie-toets. Voys kan alleen uitwijken zolang de centrale nog niet heeft opgenomen.</p>
        <fieldset className="my-4 space-y-2 rounded-lg border border-gray-200 p-3">
          <legend className="px-1 font-medium">Feestdagen en andere sluitingsdagen</legend>
          <p>Op een sluitingsdag blijft de balie dicht. De uitzondering voor recente terugbellers op 0181 blijft gelden. Op 25 en 26 december, 31 december en 1 januari klinkt een eigen feestdagtekst. Andere datums krijgen de algemene sluitingstekst.</p>
          <p className="text-gray-600">Elke datum geldt één keer voor beide lijnen. Wijzigingen gelden zodra de centrale ze bevestigt.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">Hele dag gesloten op
              <input type="date" className={field} value={closed} onChange={e=>setClosed(e.target.value)}/>
            </label>
            <button type="button" className={field} disabled={busy||!closed||data.config.closedDates.includes(closed)}
              onClick={()=>mutate('/api/pbx/config',{...data.config,closedDates:[...data.config.closedDates,closed].sort()})}>Sluitingsdag toevoegen</button>
          </div>
          {data.config.closedDates.length===0 ? <p className="text-gray-500">Geen sluitingsdagen ingesteld.</p> :
            <ul className="divide-y divide-gray-100">{[...new Set(data.config.closedDates)].sort().map(day=>
              <li key={day} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <time dateTime={day}>{new Date(day+'T12:00:00Z').toLocaleDateString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'full'})}</time>
                <button type="button" disabled={busy} className={field} aria-label={'Sluitingsdag verwijderen '+day}
                  onClick={()=>mutate('/api/pbx/config',{...data.config,closedDates:data.config.closedDates.filter(d=>d!==day)})}>Verwijderen</button>
              </li>)}</ul>}
        </fieldset>
        <div className="flex flex-wrap items-end gap-3 [&_label]:max-w-full"><label>Verantwoordelijke<select className={`ml-2 ${field}`} value={owner??data.config.ownerId??''} onChange={e=>setOwner(e.target.value)}><option value="">Algemeen · Anja en Trudie</option>{users.filter(u=>u.name!=="Algemeen").map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <button type="button" disabled={busy} className={field} onClick={()=>mutate('/api/pbx/config',{...data.config,ownerId:(owner??data.config.ownerId)||null})}>Verantwoordelijke opslaan</button>
        </div>
      </details>
    </>}
    {focus?<a href="/telefonie?opvang=1" className="mt-4 inline-block text-primary underline">Alle terugbelverzoeken tonen</a>:<div className="mt-5 flex flex-wrap gap-2 border-t border-gray-200 pt-4">{[['active','Terugbellen'],['done','Afgerond'],['information','Informatie en gemist']].map(([value,label])=><button key={value} className={`rounded px-3 py-2 text-sm ${tab===value?'bg-primary text-white':'bg-gray-100'}`} onClick={()=>{setTab(value);setPage(1);}}>{label}</button>)}</div>}
    <div className="mt-3 space-y-3">{[...groups].map(([key,calls])=>{const first=calls[0];return <article key={key} className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><strong>{first.contactName||first.phone||"Nummer ontbreekt — uitzoeken"}</strong> <span className="text-sm text-gray-500">{first.contactName&&first.phone} · {calls.length} {calls.length===1?'oproep':'oproepen'}</span></div>
      {first.task&&<div className="flex flex-wrap gap-2"><select aria-label="Status terugbeltaak" disabled={busy} className={field} value={first.task.status} onChange={e=>mutate(`/api/pbx/requests/${first.id}`,{status:e.target.value,taskUpdatedAt:first.task?.updatedAt})}>{Object.entries(statusLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><select aria-label="Verantwoordelijke terugbeltaak" disabled={busy} className={field} value={first.task.assigneeId} onChange={e=>mutate(`/api/pbx/requests/${first.id}`,{assigneeId:e.target.value,taskUpdatedAt:first.task?.updatedAt})}>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select><input aria-label="Opvolgen uiterlijk" className={field} type="datetime-local" defaultValue={localInput(first.task.dueDate)} key={first.task.dueDate} onBlur={e=>{if(e.target.value&&new Date(e.target.value).toISOString()!==first.task?.dueDate)void mutate(`/api/pbx/requests/${first.id}`,{dueDate:new Date(e.target.value).toISOString(),taskUpdatedAt:first.task?.updatedAt});}}/></div>}</div>
      {first.canClaim&&first.task&&first.taskId&&<div className="mt-2"><ClaimCallback id={first.taskId} updatedAt={first.task.updatedAt}/></div>}
      {calls.map(r=><div key={r.id} className={r.id===focus?"mt-3 rounded-lg bg-emerald-50 p-3 text-sm":"mt-3 border-t pt-2 text-sm"}><p>{new Date(r.receivedAt).toLocaleString('nl-NL')} · {r.webLanguage?'Terugbelverzoek via website':r.kind==='manual'?(r.notes?.startsWith('Terugbellen in het ')?'Terugbelverzoek via WhatsApp':r.notes?.startsWith('Taalvoorkeur controleren')?'Taalvoorkeur controleren':'Intern terugbelverzoek'):r.voiceMessage?.topic==='bezichtiging'?'Bezichtigingsaanvraag':r.kind==='callback'?'Terugbelverzoek':r.kind==='viewing'?'Woninglink':'Gemiste oproep'}{r.kind!=='manual' && (r.consentAt?' · WhatsApp gevraagd':' · Geen WhatsApp gevraagd')}</p>
        {r.phoneCards && <PhoneCards options={r.phoneCards} link={async card=>{
          await mutate('/api/pbx/requests/'+r.id,{contactId:card.id,fromPhone:true,card});
        }}/>}
        {r.kind==='manual' && r.notes && <p className="mt-2 whitespace-pre-wrap break-words text-gray-800">{r.notes}</p>}
        {r.webLanguage&&<div className="my-2 rounded border border-gray-200 p-3">
          <strong>Voorkeurstaal · {new Intl.DisplayNames(["nl"],{type:"language"}).of(r.webLanguage)}</strong>
          {r.languageSaved?<p role="status">Opgeslagen in Mautic</p>:r.canSaveLanguage&&<>
            <p>Vraag bij het terugbellen of dit het juiste nummer en de gewenste taal zijn. Zonder bestaande relatie wordt een contact aangemaakt.</p>
            {!r.contactId&&r.phoneCards&&r.phoneCards.total>1?<p>Koppel eerst de juiste contactkaart hierboven.</p>:
            <button type="button" className={choice(true)+" mt-2"} disabled={busy} onClick={()=>void saveLanguage(r)}>Gecontroleerd · taal opslaan in Mautic</button>}
          </>}
        </div>}
        {r.messages.map((m,i)=><p key={i} className={m.status==='uncertain'||m.status==='failed'?'text-amber-800':'text-gray-600'}>WhatsApp: {messageLabels[m.delivery==='READ'||m.delivery==='DELIVERED'?m.delivery:m.status]||m.status}{m.error?` — ${m.error}`:''}</p>)}
        {r.kind==='manual'?null:r.recordingDeletedAt?<p className="text-gray-500">Opname verwijderd na bewaartermijn.</p>:r.recordingHash?<audio className="my-2 max-w-full" controls preload="none" src={`/api/pbx/requests/${r.id}/recording`}/>:<p className="text-gray-500">Geen opname beschikbaar.</p>}
        <VoiceMessageCard message={r.voiceMessage}/>
        <div className="my-2 flex flex-wrap gap-4">{r.phone&&r.canDial&&<Belknop source="request" id={r.id} phone={r.phone} assigneeId={r.task?.assigneeId}/>}{r.conversationId&&<a className="text-primary underline" href={`/whatsapp?conversation=${r.conversationId}`}>Open WhatsApp</a>}{r.contactId&&<a className="text-primary underline" href={`/contacten?contactId=${r.contactId}`}>Contact</a>}{calls.length>1&&<button disabled={busy} className="text-primary underline" onClick={()=>mutate(`/api/pbx/requests/${r.id}`,{split:true,taskUpdatedAt:r.task?.updatedAt})}>Apart onderwerp maken</button>}</div>
        <details><summary className="cursor-pointer">Notitie en contactkoppeling</summary><textarea aria-label="Notitie terugbelverzoek" className={`mt-2 block w-full ${field}`} key={r.notes} defaultValue={r.notes||''} placeholder="Onderwerp of resultaat van het terugbellen" onBlur={e=>{if(e.target.value!==(r.notes||''))void mutate(`/api/pbx/requests/${r.id}`,{notes:e.target.value});}}/>
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void mutate(`/api/pbx/requests/${r.id}`,{contactId:Number(f.get('contactId'))});}}><input className={field} name="contactId" type="number" min="1" required placeholder="Mautic-contactnummer" aria-label="Mautic-contactnummer"/><button disabled={busy} className={field}>Contact koppelen</button></form></details>
      </div>)}
    </article>;})}{rows.length===0&&<p className="py-4 text-sm text-gray-500">Geen verzoeken in dit overzicht.</p>}</div>
    {(page>1||total>50)&&<div className="mt-4 flex flex-wrap items-center gap-3 text-sm"><button className={field} disabled={page===1} onClick={()=>setPage(page-1)}>Vorige</button><span>{total} {total===1?"oproep":"oproepen"} · pagina {page}</span><button className={field} disabled={page*50>=total} onClick={()=>setPage(page+1)}>Volgende</button></div>}
  </PhonePanel>;
}
