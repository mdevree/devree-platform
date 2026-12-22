"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import type {getBids} from "@/lib/biedingenStore";
type Rows=Awaited<ReturnType<typeof getBids>>;
const terms:Record<string,string>={geen:"Geen voorbehoud",bedenktijd:"Binnen bedenktijd",voorbehoud:"Voorbehoud"};
const eur=new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR",minimumFractionDigits:0});
function dateNL(s:string){return s.slice(8,10)+"-"+s.slice(5,7)+"-"+s.slice(0,4)+" "+s.slice(11,16)}
export function BidList({rows,overview=false}:{rows:Rows;overview?:boolean}){
  return <div className="overflow-auto"><table className="w-full text-left text-sm">
    <thead className="text-gray-500"><tr>{overview&&<th className="p-3">Verkoopproject</th>}
    {["Biedingsdatum","Bedrag","Status","Financiering","Bouwkundige keuring","Gelezen op"].map(s=><th key={s} className="p-3 font-medium">{s}</th>)}</tr></thead>
    <tbody>{rows.map(b=><tr key={b.bidId} className="border-t border-gray-100">
      {overview&&<td className="p-3">{b.projectId?<Link className="text-primary underline" href={"/projecten/"+b.projectId}>{b.objectCode}</Link>:<span className="text-amber-800">Te controleren</span>}<div>{b.address||"Adres ontbreekt"}</div></td>}
      <td className="p-3 whitespace-nowrap">{dateNL(b.bidLocal)}{b.extraLocal&&<div className="text-xs">Ook getoond {dateNL(b.extraLocal)}</div>}</td>
      <td className="p-3 whitespace-nowrap font-semibold">{eur.format(b.priceCents/100)}</td>
      <td className={"p-3 "+(b.status==="Lopend"?"text-primary font-semibold":"text-gray-600")}>{b.status}</td>
      <td className="p-3">{terms[b.finance||""]||"Onbekend"}</td><td className="p-3">{terms[b.inspection||""]||"Onbekend"}</td>
      <td className="p-3 text-gray-600">{new Date(b.observedAt).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam",dateStyle:"short",timeStyle:"short"})}</td>
    </tr>)}</tbody></table></div>
}
export function ProjectBids({projectId}:{projectId:string}){
  const [data,setData]=useState<{id:string;rows:Rows}|null>(null);
  useEffect(()=>{
    const c=new AbortController();
    fetch("/api/realworks-biedingen?project="+encodeURIComponent(projectId),{signal:c.signal,cache:"no-store"})
      .then(async r=>{if(r.ok){const rows=await r.json();if(!c.signal.aborted)setData({id:projectId,rows})}}).catch(()=>{});
    return ()=>c.abort();
  },[projectId]);
  if(!data||data.id!==projectId)return null;
  return <section className="mb-5 rounded-xl border border-gray-200 bg-white p-5">
    <div className="flex items-center justify-between"><h3 className="font-semibold">Biedingen uit Realworks</h3>
    <Link href="/projecten/biedingen" className="text-sm text-primary underline">Alle biedingen</Link></div>
    <p className="my-2 text-sm text-gray-600">{data.rows.length?"Laatste waarneming per bod. Controleer wijzigingen en volledige voorwaarden in Realworks.":"Nog geen biedingen aan dit project gekoppeld."}</p>
    {data.rows.length>0&&<BidList rows={data.rows}/>}
  </section>
}
