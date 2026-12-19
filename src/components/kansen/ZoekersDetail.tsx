"use client";

import { useEffect, useRef, useState } from "react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import type { ZoekDetail, ZoekRegel } from "@/lib/zoekersBalie";

const moment = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam",
});

function Kenmerken({ titel, items }: { titel: string; items: string[] }) {
  return (
    <div>
      <h4 className="font-semibold">{titel}</h4>
      {items.length > 0 ? (
        <ul className="mt-1 list-disc space-y-1 pl-4">
          {items.map((item, index) => <li key={index}>{item}</li>)}
        </ul>
      ) : <p className="text-gray-500">Niet vermeld</p>}
    </div>
  );
}

function EerderAanbod({ resultaten }: Pick<ZoekDetail, "resultaten">) {
  const [zoek, setZoek] = useState("");
  const [aantal, setAantal] = useState(8);
  const woorden = zoek.trim().toLowerCase().split(/\s+/);
  const woningen = resultaten.filter((r) => woorden.every((woord) => r.adres.toLowerCase().includes(woord)));
  return (
    <section className="space-y-2 border-t border-gray-200 pt-4">
      <h4 className="text-base font-semibold">Woningen in Realworks</h4>
      {resultaten.length > 0 && (
        <input type="search" autoComplete="off" spellCheck={false} aria-label="Zoek in eerdere woningen" value={zoek}
          onChange={(e) => { setZoek(e.target.value); setAantal(8); }}
          placeholder="Straat, huisnummer of plaats"
          className="h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-primary focus:ring-1 focus:ring-primary" />
      )}
      {woningen.length === 0 ? (
        <p>Geen woning gevonden in deze lijst. Controleer de volledige historie in Realworks.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {woningen.slice(0, aantal).map((w, index) => (
            <li className="py-2" key={index}>
              <div className="flex flex-wrap justify-between gap-1">
                <span className="font-medium">{w.adres || "Adres onbekend"}</span>
                {w.prijs != null && <span>€ {w.prijs.toLocaleString("nl-NL")}</span>}
              </div>
              <p className="text-xs leading-5 text-gray-600">
                {w.favoriet && <span className="font-bold text-primary">Favoriet · </span>}
                {w.verzonden ? "Verzonden " + moment.format(Date.parse(w.verzonden)) : "Geen verzenddatum"}
                {w.bekeken && " · Bekeken " + moment.format(Date.parse(w.bekeken))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {woningen.length > aantal && (
        <button type="button" className="w-full rounded-lg border border-gray-200 px-3 py-2 font-semibold text-primary"
          onClick={() => setAantal(aantal + 20)}>Meer tonen ({woningen.length - aantal} resterend)</button>
      )}
    </section>
  );
}

type Props = { kans?:string; regel: ZoekRegel; bedrag: string; sluiten: () => void };

export default function ZoekersDetail({ regel, bedrag, sluiten, kans }: Props) {
  const dialoog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<ZoekDetail | null>(null);
  const [fout, setFout] = useState(false);
  useEffect(() => {
    dialoog.current?.showModal();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setFout(true);
    }, 25000);
    async function ophalen() {
      try {
        const response = await fetch("/api/realworks/searchers/balie?id=" + encodeURIComponent(regel.id), {
          signal: controller.signal, cache: "no-store", redirect: "error", mode: "same-origin",
        });
        if (!response.ok) throw new Error();
        const data: ZoekDetail = await response.json();
        if (data.id !== regel.id) throw new Error();
        if (!controller.signal.aborted) setDetail(data);
      } catch {
        if (!controller.signal.aborted) setFout(true);
      } finally {
        clearTimeout(timer);
      }
    }
    void ophalen();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [regel.id]);

  const controles = [...new Set([...regel.controles, ...(detail?.controles ?? [])])];
  return (
    <dialog ref={dialoog} onClose={sluiten} aria-labelledby="zoeker-naam"
      className="m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto overscroll-contain rounded-2xl bg-white text-sm text-gray-900 shadow-xl backdrop:bg-gray-950/45">
      <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b border-gray-200 bg-white p-4 sm:px-6">
        <div className="min-w-0">
          <h3 id="zoeker-naam" className="break-words text-xl font-bold">{regel.naam || "Naam onbekend"}</h3>
          <p className="text-gray-600">{regel.soort} · {regel.status} · {bedrag}</p>
        </div>
        <button type="button" aria-label="Sluiten" className="shrink-0 rounded-full bg-gray-100 p-2.5 hover:bg-gray-200"
          onClick={() => dialoog.current?.close()}><XMarkIcon aria-hidden className="size-5" /></button>
      </div>
      <div className="space-y-4 break-words p-4 sm:p-6">
        <div>
          <p className="font-medium">{regel.plaatsen.join(", ") || "Zoekgebied onbekend"}</p>
          <p className="mt-1 text-xs text-gray-600">Realworks · Ontvangen {moment.format(Date.parse(regel.bijgewerkt))}</p>
        </div>
        {fout && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">
          De opdracht kon niet worden gecontroleerd. Vernieuw de pagina en controleer de aanvraag in Realworks.
        </p>}
        {!detail && !fout && <p role="status">Opdracht en koppeling controleren…</p>}
        {(controles.length > 0 || detail) && (
          <section className={controles.length > 0 ? "rounded-lg bg-amber-50 p-3 text-amber-950" : "rounded-lg bg-emerald-50 p-3 text-primary-dark"}>
            <h4 className="font-semibold">{controles.length > 0 ? "Eerst controleren" : "Volgende stap"}</h4>
            {controles.length > 0 && <ul className="list-disc pl-4">{controles.map((tekst) => <li key={tekst}>{tekst}</li>)}</ul>}
            {detail && <p className="mt-1">{detail.actie}</p>}
            {kans && detail && !controles.length && <a className="mt-3 inline-flex rounded-md bg-slate-900 px-4 py-2 font-semibold text-white" href={kans}>Woningkans bekijken →</a>}
            {detail && <p className="mt-2 text-xs">Mautic · {detail.broncontrole}</p>}
          </section>
        )}
        {detail && (
          <>
            <dl className="grid grid-cols-3 gap-2 rounded-xl border border-gray-200 py-3 text-center">
              {([["Verzonden", regel.verzonden], ["Bekeken", regel.bekeken], ["Favoriet", regel.favoriet]] as const).map(([naam, waarde]) => (
                <div key={naam}>
                  <dt className="text-xs text-gray-600">{naam}</dt>
                  <dd className="text-xl font-semibold">{waarde}</dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-3 sm:grid-cols-2">
              <Kenmerken titel="Harde eisen · Realworks" items={detail.eisen} />
              <Kenmerken titel="Wensen · Realworks" items={detail.wensen} />
            </div>
            {detail.toelichting && <div>
              <h4 className="font-semibold">Notities · Realworks</h4>
              <p className="mt-1 whitespace-pre-line">{detail.toelichting}</p>
            </div>}
            {detail.aanvullingen.length > 0 && (
              <div className="rounded-lg bg-gray-50 p-3">
                <Kenmerken titel="Aanvullingen · WhatsApp" items={detail.aanvullingen} />
                <p className="mt-2 text-xs text-gray-600">Controleer afwijkingen met de zoekopdracht in Realworks.</p>
              </div>
            )}
            <EerderAanbod resultaten={detail.resultaten} />
          </>
        )}
      </div>
    </dialog>
  );
}
