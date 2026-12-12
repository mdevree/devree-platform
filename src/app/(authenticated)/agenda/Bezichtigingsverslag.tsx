"use client";
import {
  suggest,
  topics,
  labels,
  type Step,
  type Topic,
} from "@/lib/office/notes";
import { useEffect, useState, useRef } from "react";
import {
  leegVerslag,
  verkoopstatussen,
  type Invoer,
  type Verslag,
} from "@/lib/bezichtigingsverslag";

export default function Bezichtigingsverslag({
  id,
  contactId,
  naam,
  begin,
  type,
}: {
  begin: string | null;
  type: string | null;
  id: string;
  contactId: number | null;
  naam: string | null;
}) {
  const [invoer, setInvoer] = useState<Invoer>(leegVerslag);
  const [verslag, setVerslag] = useState<Verslag | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [melding, setMelding] = useState("");
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [feedback, setFeedback] = useState<Topic[] | null>(null);
  const [brief, setBrief] = useState<{ title: string; href: string }[]>([]);
  const [automatic, setAutomatic] = useState({
    actions: false,
    feedback: false,
  });
  const start = useRef(0);
  const url = "/api/agenda/" + encodeURIComponent(id) + "/verslag";
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const { verslag: v, briefing, automatic: enabled } = await r.json();
        if (controller.signal.aborted) return;
        setAutomatic(enabled || { actions: false, feedback: false });
        setBrief(briefing || []);
        setSteps(v?.acties ?? null);
        setFeedback(v?.feedback ?? null);
        setVerslag(v);
        setInvoer(v?.invoer || leegVerslag);
        setReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMelding(
            "Het opgeslagen verslag kon niet worden geladen. Open de afspraak opnieuw.",
          );
      });
    return () => controller.abort();
  }, [url]);
  const office = !!begin && !/aankoop|blok/i.test(type || "");
  const auto = office
    ? suggest(invoer.notities, invoer.vervolgactie, new Date(begin!))
    : { steps: [], feedback: [] };
  const items = steps ?? (automatic.actions ? auto.steps : []);
  const tags = feedback ?? (automatic.feedback ? auto.feedback : []);
  function edit(i: number, change: Partial<Step>) {
    setSteps(items.map((item, k) => (k === i ? { ...item, ...change } : item)));
  }
  async function save(actie: "concept" | "verwerk") {
    setBusy(true);
    setMelding("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actie,
          invoer,
          contactId,
          begin,
          acties: items,
          feedback: tags,
          seconds: start.current
            ? Math.round((Date.now() - start.current) / 1000)
            : null,
          versie: verslag?.versie ?? 0,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Opslaan mislukt.");
      setVerslag(data.verslag);
      setSteps(data.verslag.acties ?? null);
      setFeedback(data.verslag.feedback ?? null);
      setInvoer(data.verslag.invoer);
      setMelding(
        data.melding ||
          (data.verslag.status === "concept"
            ? "Concept opgeslagen bij deze afspraak."
            : "Opgeslagen bij de afspraak en in Mautic."),
      );
    } catch (e) {
      setMelding(e instanceof Error ? e.message : "Opslaan niet bevestigd.");
    } finally {
      setBusy(false);
    }
  }
  function change(k: keyof Invoer, value: string) {
    if (!start.current) start.current = Date.now();
    setInvoer((previous) => ({ ...previous, [k]: value }));
    setMelding("Wijzigingen nog niet opgeslagen.");
  }
  const locked =
    busy ||
    !ready ||
    verslag?.status === "verwerken" ||
    verslag?.status === "verwerkt";
  const inputClass = "mt-1 w-full rounded-lg border bg-white p-2 text-base";
  return (
    <section className="rounded-xl border p-4">
      {brief.length > 0 && (
        <div className="mb-3 rounded-lg bg-slate-50 p-3 text-sm">
          <strong>Voor deze afspraak</strong>
          {brief.map((b) => (
            <a
              key={b.href}
              href={b.href}
              className="mt-1 block text-primary underline"
            >
              {b.title}
            </a>
          ))}
        </div>
      )}
      <h3 className="font-semibold">Bezichtigingsverslag</h3>
      {verslag?.pdf && !locked ? (
        <p>
          Dit PDF-verslag is al verwerkt. Controleer alleen de vervolgpunten.
        </p>
      ) : (
        !locked && (
          <p className="text-sm text-gray-600">
            Typ of dicteer de reactie en wat je hebt afgesproken. Controleer de
            vervolgpunten hieronder.
          </p>
        )
      )}
      {verslag?.status === "verwerkt" && <p>Verwerkt in Mautic.</p>}
      <fieldset disabled={locked} className="mt-3 space-y-3">
        <label className="block">
          Reactie en vragen van de kijker
          <textarea
            className={inputClass}
            rows={4}
            maxLength={8000}
            disabled={!!verslag?.pdf}
            value={invoer.notities}
            onChange={(e) => change("notities", e.target.value)}
          />
        </label>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-primary">
            Meer gegevens en losse vervolgactie
          </summary>
          <label className="block">
            Interesse (0–100)
            <input
              className={inputClass}
              type="number"
              min="0"
              max="100"
              inputMode="numeric"
              disabled={!!verslag?.pdf}
              value={invoer.interesse}
              onChange={(e) => change("interesse", e.target.value)}
            />
          </label>
          <label className="block">
            Verkoopgesprek
            <select
              className={inputClass}
              disabled={!!verslag?.pdf}
              value={invoer.verkoopstatus}
              onChange={(e) => change("verkoopstatus", e.target.value)}
            >
              <option value="">Geen status ingevuld</option>
              {Object.entries(verkoopstatussen).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Afgesproken vervolgactie
            <textarea
              className={inputClass}
              rows={2}
              maxLength={2000}
              disabled={!!verslag?.pdf}
              value={invoer.vervolgactie}
              onChange={(e) => change("vervolgactie", e.target.value)}
            />
          </label>
        </details>
        {office && (
          <div className="space-y-2 border-t pt-3">
            <strong className="text-sm">Vervolg na afronden</strong>
            {items.map((item, i) => (
              <div key={i} className="space-y-2 rounded-lg bg-slate-50 p-3">
                <select
                  aria-label="Wie is aan zet"
                  className={inputClass}
                  value={item.kind}
                  onChange={(e) =>
                    edit(i, { kind: e.target.value as Step["kind"], due: "" })
                  }
                >
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <textarea
                  aria-label="Onderwerp"
                  maxLength={180}
                  className={inputClass}
                  rows={2}
                  value={item.title}
                  onChange={(e) => edit(i, { title: e.target.value })}
                />
                {["promise", "check"].includes(item.kind) && (
                  <label className="block text-sm">
                    Uiterlijk in Nederland (optioneel)
                    <input
                      className={inputClass}
                      type="datetime-local"
                      value={item.due}
                      onChange={(e) => edit(i, { due: e.target.value })}
                    />
                  </label>
                )}
                {!locked && (
                  <button
                    type="button"
                    className="text-sm text-red-700"
                    onClick={() => setSteps(items.filter((_, k) => i !== k))}
                  >
                    Dit punt weglaten
                  </button>
                )}
              </div>
            ))}
            {!locked && (
              <div className="flex flex-wrap gap-3 text-sm text-primary">
                <button
                  type="button"
                  onClick={() =>
                    setSteps([
                      ...items,
                      { title: "", due: "", kind: "promise" },
                    ])
                  }
                >
                  + Afspraak toevoegen
                </button>
                {automatic.actions && steps !== null && (
                  <button type="button" onClick={() => setSteps(null)}>
                    Opnieuw uit notitie halen
                  </button>
                )}
              </div>
            )}
            {!items.length && (
              <p className="text-sm text-gray-600">
                Geen vervolgactie voorgesteld.
              </p>
            )}
            <details open={tags.length > 0}>
              <summary className="cursor-pointer text-sm font-medium">
                Voor verkopersupdate ({tags.length})
              </summary>
              <p className="my-2 text-xs">
                Alleen aangevinkte reacties kunnen in het concept komen.
                Controleer de selectie.
              </p>
              {Object.entries(topics).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={tags.includes(k as Topic)}
                    onChange={(e) =>
                      setFeedback(
                        e.target.checked
                          ? [...tags, k as Topic]
                          : tags.filter((t) => t !== k),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </details>
            <p className="text-xs text-gray-600">
              De medewerker die afrondt krijgt de taken. Er gaat geen bericht
              naar een klant.
            </p>
          </div>
        )}
      </fieldset>
      {ready && verslag?.status !== "verwerkt" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {verslag?.status !== "verwerken" && (
            <button
              disabled={busy}
              onClick={() => save("concept")}
              className="rounded-lg border px-3 py-2"
            >
              Concept bewaren
            </button>
          )}
          {contactId ? (
            <button
              disabled={busy}
              onClick={() => save("verwerk")}
              className="rounded-lg bg-primary px-3 py-2 text-white"
            >
              {verslag?.status === "verwerken"
                ? "Verwerking opnieuw proberen"
                : "Afronden voor " + (naam || "gekoppeld contact")}
            </button>
          ) : (
            <p>
              Kies een Mautic-contact bij deze afspraak om het verslag af te
              ronden.
            </p>
          )}
        </div>
      )}
      {verslag?.status === "verwerkt" && (
        <a
          href={"/opvolging?afspraak=" + encodeURIComponent(id)}
          className="mt-2 block text-sm text-primary underline"
        >
          Bekijk vervolg en historie
        </a>
      )}
      <p role="status" className="mt-2 text-sm">
        {melding || (!ready ? "Verslag laden…" : "")}
      </p>
    </section>
  );
}
