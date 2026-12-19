"use client";

import { useMemo, useState } from "react";
import { ChevronRightIcon, MagnifyingGlassIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import type { ZoekOverzicht, ZoekRegel } from "@/lib/zoekersBalie";
import ZoekersDetail from "./ZoekersDetail";

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const tijd = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam",
});

function budget({ minimum, maximum }: ZoekRegel) {
  if (minimum == null && maximum == null) return "Budget onbekend";
  if (minimum == null) return "Tot " + euro.format(maximum!);
  if (maximum == null) return "Vanaf " + euro.format(minimum);
  return euro.format(minimum) + " – " + euro.format(maximum);
}

function standaard(tekst: string) {
  return tekst.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-’']/g, " ");
}

export default function ZoekersOverzicht({ overzicht }: { overzicht: ZoekOverzicht }) {
  const { regels, laatsteRonde, bezig, peildatum } = overzicht;
  const [zoek, setZoek] = useState("");
  const [filter, setFilter] = useState("Alles");
  const [soort, setSoort] = useState("");
  const [keuze, setKeuze] = useState<ZoekRegel | null>(null);
  const kandidaten = useMemo(() => {
    const woorden = standaard(zoek).trim().split(/\s+/);
    return regels.filter((r) => {
      if (soort && r.soort !== soort) return false;
      const tekst = standaard([r.naam, ...r.plaatsen].join(" "));
      return woorden.every((woord) => tekst.includes(woord));
    });
  }, [regels, zoek, soort]);
  const groepen = [
    { label: "Alles", items: kandidaten },
    { label: "Lopend", items: kandidaten.filter((r) => r.status === "Lopend") },
    { label: "Wachtend", items: kandidaten.filter((r) => r.status === "Wachtend") },
    { label: "Controle nodig", items: kandidaten.filter((r) => r.controles.length > 0) },
  ];
  const zichtbaar = groepen.find((g) => g.label === filter)?.items ?? [];
  const waarschuwing = !laatsteRonde || Date.parse(peildatum) - Date.parse(laatsteRonde) > 12 * 3600000;
  return (
    <div className="mt-2 space-y-3">
      <div className="flex flex-wrap justify-between gap-1 text-sm text-gray-600">
        <p>Realworks · {regels.length} zoekopdrachten · Stand van {tijd.format(Date.parse(peildatum))}</p>
        <p className={waarschuwing ? "font-medium text-amber-900" : ""}>
          {bezig && "Bezig met ophalen · "}
          {laatsteRonde ? "Laatste ronde " + tijd.format(Date.parse(laatsteRonde)) : "Geen bevestigde ronde"}
        </p>
      </div>
      {waarschuwing && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          Er is de afgelopen 12 uur geen bevestigde ronde. Controleer de actuele opdracht in Realworks.
        </p>
      )}
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Zoek op naam of plaats</span>
          <MagnifyingGlassIcon aria-hidden className="absolute left-3 top-3 size-5 text-gray-500" />
          <input type="search" autoComplete="off" spellCheck={false} value={zoek} onChange={(e) => setZoek(e.target.value)}
            className="h-11 w-full rounded-lg border border-gray-300 bg-white pl-10 pr-2 text-base focus:border-primary focus:ring-1 focus:ring-primary"
            placeholder="Naam of plaats" />
        </label>
        <select aria-label="Koop of huur" className="h-11 rounded-lg border border-gray-300 bg-white px-2 text-sm"
          value={soort} onChange={(e) => setSoort(e.target.value)}>
          <option value="">Koop en huur</option>
          <option>Koop</option>
          <option>Huur</option>
        </select>
      </div>
      <div role="group" aria-label="Filter zoekopdrachten" className="flex flex-wrap gap-2">
        {groepen.map(({ label, items }) => (
          <button key={label} type="button" aria-pressed={filter === label} onClick={() => setFilter(label)}
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white">
            {label} <span className="ml-1 font-semibold tabular-nums">{items.length}</span>
          </button>
        ))}
      </div>
      <p className="text-sm text-gray-600" role="status">
        {zichtbaar.length} {zichtbaar.length === 1 ? "opdracht" : "opdrachten"} in beeld. Open een opdracht om de Mautic-koppeling te controleren.
      </p>
      {zichtbaar.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center">
          <p>Geen zoekopdrachten gevonden.</p>
          {(filter !== "Alles" || zoek || soort) && (
            <button type="button" className="mt-2 font-medium text-primary underline"
              onClick={() => { setZoek(""); setSoort(""); setFilter("Alles"); }}>Wis alle filters</button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {zichtbaar.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setKeuze(r)} aria-haspopup="dialog"
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-emerald-50/60 focus-visible:outline-primary lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <span className="min-w-0">
                  <span className="block break-words font-semibold text-gray-950">{r.naam || "Naam onbekend"}</span>
                  <span className="text-gray-600">{r.soort} · {r.status}</span>
                  {r.controles.length > 0 && (
                    <span className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-900">
                      <ExclamationTriangleIcon aria-hidden className="size-4 shrink-0" /> Controle nodig
                    </span>
                  )}
                </span>
                <span className="col-start-1 min-w-0 lg:col-start-auto">
                  <span className="block">{budget(r)}</span>
                  <span className="block truncate text-gray-600">{r.plaatsen.join(", ") || "Zoekgebied onbekend"}</span>
                </span>
                <span className="col-start-1 text-xs text-gray-600 lg:col-start-auto">
                  <span className="block">{r.verzonden} verzonden · {r.bekeken} bekeken</span>
                  Ontvangen {tijd.format(Date.parse(r.bijgewerkt))}
                </span>
                <ChevronRightIcon aria-hidden className="col-start-2 row-span-3 row-start-1 size-4 text-gray-500 lg:col-start-4 lg:row-span-1" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {keuze && <ZoekersDetail regel={keuze} bedrag={budget(keuze)} sluiten={() => setKeuze(null)} />}
    </div>
  );
}

export function OpenKans({regel,href}:{regel?:ZoekRegel;href:string}){
 const [open,setOpen]=useState(false);
 if(!regel)return <p>Ververs eerst de lijst.</p>;
 return <>
 <button type="button" className="mt-2 min-h-10 rounded-lg border border-slate-200 px-3 font-semibold text-primary" onClick={()=>setOpen(true)}>Zoekprofiel controleren</button>
 {open&&<ZoekersDetail regel={regel} bedrag={budget(regel)} kans={href} sluiten={()=>setOpen(false)}/>}
 </>;
}
