"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  bijzonder,
  fases,
  past,
  type Fase,
  type Overzicht,
  type Tip,
} from "@/lib/buurttips";

const Kaart = dynamic(() => import("./Kaart"), {
  ssr: false,
  loading: () => <div className="h-72 animate-pulse bg-slate-100 rounded-xl" />,
});
const veld =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 min-w-0 w-full";
const lijst = (items: string[]) =>
  Array.from(new Set(items)).sort((a, b) => a.localeCompare(b, "nl"));
const datum = (s: string) =>
  new Date(s).toLocaleString("nl-NL", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Amsterdam",
  });

function Redactie({ tip, bewaar }: { tip: Tip; bewaar: (t: Tip) => void }) {
  const [fase, setFase] = useState(tip.fase),
    [notitie, setNotitie] = useState(tip.notitie);
  const [melding, bericht] = useState("");
  async function opslaan() {
    bericht("Bezig…");
    try {
      const r = await fetch("/api/buurttips", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: tip.id, fase, notitie }),
      });
      if (!r.ok) throw Error();
      bewaar({ ...tip, ...(await r.json()) });
      bericht("Opgeslagen");
    } catch {
      bericht(
        "Opslaan mislukt. Controleer je sessie en verwijder eventuele dossierlinks.",
      );
    }
  }
  return (
    <section className="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-semibold text-primary">
        {tip.thema} · {lijst([tip.plaats, tip.wijk, tip.buurt]).join(" / ")}
      </div>
      <h2 className="mt-1 text-xl font-bold break-words">{tip.titel}</h2>
      <p className="mt-2 text-sm">
        {tip.details || "Alleen een plaatsaanduiding. Verken de locatie."}
      </p>
      {!tip.notitie && tip.details.includes("bever genoemd") && (
        <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm">
          Video-idee · Welke sporen van een bever kun je hier vinden? Controleer
          de melding en film de wandeling. Houd een eventuele verblijfplaats
          buiten beeld.
        </p>
      )}
      <p className="my-3 text-xs text-gray-500">
        Move · Laatst gezien op {datum(tip.gezien)}. Controleer de plek en de
        genoemde details vóór opname.
      </p>
      <label className="text-xs font-semibold">
        Redactiestatus
        <select
          className={veld + " mt-1"}
          value={fase}
          onChange={(e) => {
            setFase(e.target.value as Fase);
            bericht("");
          }}
        >
          {fases.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label className="mt-3 block text-xs font-semibold">
        Invalshoek of gecontroleerde bron
        <textarea
          maxLength={800}
          rows={6}
          className={veld + " mt-1 font-normal"}
          value={notitie}
          onChange={(e) => {
            setNotitie(e.target.value);
            bericht("");
          }}
          placeholder="Wat wil je hier filmen? Laat privégegevens en dossierlinks weg."
        />
      </label>
      <div className="mt-2 flex items-center gap-3">
        <button
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white"
          onClick={opslaan}
          disabled={melding === "Bezig…"}
        >
          Bewaren
        </button>
        <span className="text-sm" role="status">
          {melding}
        </span>
      </div>
    </section>
  );
}
export default function Buurttips() {
  const [data, setData] = useState<Overzicht | null>(null),
    [fout, setFout] = useState(false);
  const [zoek, setZoek] = useState(""),
    [stad, setStad] = useState(""),
    [wijk, setWijk] = useState("");
  const [thema, setThema] = useState(""),
    [fase, setFase] = useState(""),
    [selectie, kies] = useState("");
  const [limiet, meer] = useState(40);
  const [verhaal, markeer] = useState(false);
  const vers = useRef(0);
  const init = useRef(false);
  const laden = useCallback(async () => {
    const nr = ++vers.current;
    try {
      const res = await fetch("/api/buurttips", { cache: "no-store" });
      if (!res.ok) throw Error();
      const volgende = (await res.json()) as Overzicht;
      if (nr !== vers.current) return;
      if (!init.current) {
        init.current = true;
        const opties = new URLSearchParams(location.search);
        const p = opties.get("plaats");
        const gekozenFase = opties.get("fase");
        if (fases.some((f) => f === gekozenFase)) setFase(gekozenFase!);
        if (opties.get("opvallend") === "1") markeer(true);
        if (p) setStad((oud) => oud || p.slice(0, 80));
      }
      setData(volgende);
      setFout(false);
    } catch {
      if (nr === vers.current) setFout(true);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(laden, 0);
    const interval = setInterval(() => {
      if (!document.hidden) void laden();
    }, 60000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [laden]);
  const tips = useMemo(
    () =>
      data?.tips.filter(
        (t) =>
          (!verhaal || bijzonder(t)) && past(t, zoek, stad, wijk, thema, fase),
      ) ?? [],
    [data, zoek, stad, wijk, thema, fase, verhaal],
  );
  const actief = tips.find((t) => t.id === selectie);
  const filter = JSON.stringify([zoek, stad, wijk, thema, fase, verhaal]);
  function reset() {
    kies("");
    meer(40);
  }
  function keuze(
    naam: string,
    waarde: string,
    opties: readonly string[],
    zet: (s: string) => void,
  ) {
    return (
      <select
        aria-label={naam}
        value={waarde}
        className={veld}
        onChange={(e) => {
          reset();
          zet(e.target.value);
        }}
      >
        <option value="">{naam}</option>
        {waarde && !opties.includes(waarde) && <option>{waarde}</option>}
        {opties.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    );
  }
  const stand = data?.stand,
    plaatsen = Object.entries(stand?.plaatsen ?? {});
  const totaal = plaatsen.reduce((s, [, p]) => s + p.totaal, 0);
  const gelezen = plaatsen.reduce((s, [, p]) => s + p.gelezen, 0);
  const fouten = plaatsen.reduce((s, [, p]) => s + p.fout, 0);
  const traag =
    stand?.status === "Bezig" &&
    data?.bijgewerkt &&
    new Date(data.bijgewerkt).getTime() + 600000 < Date.now();
  return (
    <div className="mx-auto max-w-[1580px] space-y-4 text-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Buurttips</h1>
          <p className="mt-1 text-sm text-slate-600">
            Interne redactie · Ontdek plekken voor buurtvideo’s. Gebruik een tip
            als start voor eigen onderzoek. Houd de gegevens binnen kantoor.
          </p>
        </div>
        <button
          className="rounded-lg border bg-white px-3 py-2 text-sm"
          onClick={laden}
        >
          Vernieuwen
        </button>
      </div>
      {fout && (
        <p role="alert" className="text-red-700">
          Laden mislukt. Controleer je sessie en probeer opnieuw.
        </p>
      )}
      {!data && !fout && <p>Kaartpunten ophalen…</p>}
      {data && (
        <>
          <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <summary className="cursor-pointer">
              <strong>{data.tips.length} tips</strong> ·{" "}
              {lijst(data.tips.map((t) => t.plaats)).length} plaatsen ·{" "}
              {traag
                ? "Controle nodig"
                : (stand?.status ?? "Wachten op eerste ronde")}{" "}
              · {gelezen} van {totaal} pagina’s gelezen{" "}
              {fouten > 0 ? " · " + fouten + " mislukt" : ""}
            </summary>
            <p className="my-3 text-xs text-gray-600">
              Ronde van {stand && datum(stand.start)} · {stand?.uniek} unieke
              kaartpunten binnen het gebied · {stand?.buiten} daarbuiten ·{" "}
              {stand?.onleesbaar ?? 0} onleesbare punten. Laatste update{" "}
              {data.bijgewerkt && datum(data.bijgewerkt)}. Eerdere tips blijven
              vindbaar. Meerdere punten kunnen over dezelfde plek gaan.
            </p>
            <div className="overflow-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr>
                    <th className="text-left">Woning in</th>
                    <th>Gevonden</th>
                    <th>Gelezen</th>
                    <th>Met tips</th>
                    <th>Fouten</th>
                  </tr>
                </thead>
                <tbody>
                  {plaatsen.map(([naam, p]) => (
                    <tr key={naam} className="border-t border-slate-100">
                      <td className="py-1 text-left capitalize">{naam}</td>
                      <td>{p.totaal}</td>
                      <td>{p.gelezen}</td>
                      <td>{p.metTips}</td>
                      <td>{p.fout}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <input
              aria-label="Zoeken"
              className={veld + " sm:col-span-2 lg:col-span-4 xl:col-span-2"}
              placeholder="Zoek een plek, buurt of detail…"
              value={zoek}
              onChange={(e) => {
                setZoek(e.target.value);
                reset();
              }}
            />
            {keuze(
              "Alle plaatsen",
              stad,
              lijst(data.tips.map((t) => t.plaats)),
              (s) => {
                setStad(s);
                setWijk("");
              },
            )}
            {keuze(
              "Alle wijken",
              wijk,
              lijst(
                data.tips
                  .filter((t) => !stad || t.plaats === stad)
                  .map((t) => t.wijk),
              ),
              setWijk,
            )}
            {keuze(
              "Alle thema’s",
              thema,
              lijst(data.tips.map((t) => t.thema)),
              setThema,
            )}
            {keuze("Actieve tips", fase, fases, setFase)}
          </div>
          <div className="flex flex-wrap gap-2 items-center justify-between text-sm">
            <strong>
              {tips.length} {tips.length === 1 ? "resultaat" : "resultaten"}
            </strong>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                className="accent-primary"
                checked={verhaal}
                onChange={(e) => {
                  reset();
                  markeer(e.target.checked);
                }}
              />{" "}
              Opvallende details
            </label>
            <button
              className="text-primary underline"
              onClick={() => {
                reset();
                markeer(false);
                setZoek("");
                setStad("");
                setWijk("");
                setThema("");
                setFase("");
                window.history.replaceState(null, "", "/buurttips");
              }}
            >
              Filters wissen
            </button>
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)]">
            <div className="space-y-3">
              <Kaart
                tips={tips}
                selectie={selectie}
                kies={kies}
                filter={filter}
              />
              <p className="text-xs text-slate-500">
                Kies een groep om in te zoomen. Posities zijn bij benadering.
                Wijken en buurten © CBS 2025 via PDOK.
              </p>
            </div>
            <div className="min-w-0">
              {actief && (
                <div className="space-y-2">
                  <button
                    type="button"
                    className="text-sm font-semibold text-primary underline"
                    onClick={() => kies("")}
                  >
                    ← Terug naar de lijst
                  </button>
                  <Redactie
                    key={actief.id}
                    tip={actief}
                    bewaar={(tip) => {
                      vers.current++;
                      setData(
                        (d) =>
                          d && {
                            ...d,
                            tips: d.tips.map((t) =>
                              t.id === tip.id ? tip : t,
                            ),
                          },
                      );
                    }}
                  />
                </div>
              )}
              <section
                aria-label="Gevonden tips"
                hidden={!!actief}
                className="max-h-[76vh] overflow-y-auto rounded-xl border border-slate-200 bg-white"
              >
                {!tips.length && (
                  <p className="p-5 text-sm">
                    Geen tips gevonden. Pas de filters aan of bekijk hierboven
                    de voortgang van de ronde.
                  </p>
                )}
                {tips.slice(0, limiet).map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={t.id === selectie}
                    className={
                      "block w-full border-b border-slate-100 p-4 text-left hover:bg-emerald-50 " +
                      (t.id === selectie ? "bg-emerald-50" : "")
                    }
                    onClick={() => {
                      kies(t.id);
                      if (window.innerWidth < 1024)
                        document
                          .querySelector('[aria-label="Buurttips op de kaart"]')
                          ?.scrollIntoView({ block: "center" });
                    }}
                  >
                    <span className="flex flex-wrap justify-between gap-1 text-xs text-primary">
                      <span>
                        {t.plaats} · {t.wijk === t.plaats ? t.buurt : t.wijk}
                      </span>
                      <span>{t.thema}</span>
                    </span>
                    <strong className="my-1 block break-words">
                      {t.titel}
                    </strong>
                    <span className="block text-sm text-slate-600">
                      {t.details || t.buurt}
                    </span>
                    {t.fase !== "Nieuw" && (
                      <span className="mt-2 inline-block rounded bg-emerald-100 px-2 py-1 text-xs text-primary">
                        {t.fase}
                      </span>
                    )}
                  </button>
                ))}
                {limiet < tips.length && (
                  <button
                    className="w-full p-3 text-primary underline"
                    onClick={() => meer((l) => l + 40)}
                  >
                    Meer resultaten
                  </button>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
