"use client";
import {useState} from "react";
import type {Card, PhoneCards as Options} from "@/lib/pbx/phoneCards";

export default function PhoneCards({options,link}: {
  options: Options;
  link?: (card:Card)=>Promise<void>;
}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const {cards,label,total} = options;
  async function choose(card:Card) {
    if (!link || busy || !window.confirm("Deze oproep koppelen aan contactkaart #"+card.id+"?")) return;
    setError(false);setBusy(true);
    try { await link(card); } catch { setError(true); } finally { setBusy(false); }
  }
  if (!cards.length) return <span>{total} mogelijke contacten · controleer in Mautic</span>;
  return <details className="my-1 text-sm">
    <summary className="cursor-pointer text-primary">
      {label && <span className="font-medium">{label} · </span>}
      {total===1?"1 mogelijke kaart":total+" mogelijke kaarten"}
    </summary>
    {cards.map(card=><div key={card.id} className="mt-1 flex flex-wrap items-center gap-2">
      <a className="underline" target="_blank" rel="noopener noreferrer" href={"/contacten?contactId="+card.id}>
        {card.name || "Zonder naam"} · #{card.id}{card.realworks && " · Realworks"}
      </a>
      {link && <button type="button" className="rounded border px-2 py-1" disabled={busy}
        onClick={()=>void choose(card)}>Koppelen</button>}
    </div>)}
    {error && <p role="alert">Koppeling niet bevestigd. Vernieuw de pagina en controleer de kaart.</p>}
  </details>;
}
