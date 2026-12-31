"use client";
import { useEffect, useState } from "react";
import { viewHint } from "@/lib/werkdag/core";
export type Meeting = {
  id: string;
  start: number;
  end: number;
  address: string;
};
const time = (t: number) =>
  new Date(t).toLocaleTimeString("nl-NL", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Amsterdam",
  });
export default function Doorgave({ suggested }: { suggested?: Meeting[] }) {
  const [visits, setVisits] = useState<Meeting[]>([]);
  const [selection, choose] = useState("");
  const [option, setOption] = useState("");
  const [result, setResult] = useState("");
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/werkdag/balie", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        if (v?.visits) setVisits(v.visits);
      })
      .catch(() => {});
    const handle = setInterval(() => tick(Date.now()), 10000);
    return () => {
      clearInterval(handle);
      controller.abort();
    };
  }, []);
  const current = visits.find((v) => v.id === selection);
  async function send() {
    if (!current || !option || result) return;
    setResult("Bezig…");
    try {
      const r = await fetch("/api/werkdag/balie", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Werkdag": "1" },
        body: JSON.stringify({ ...current, option }),
      });
      const data = await r.json();
      setResult(
        r.ok
          ? data.push
            ? "In Kantoor · push aangeboden"
            : "In Kantoor · geen push bevestigd"
          : "Niet opgeslagen. Controleer de afspraak.",
      );
    } catch {
      setResult("Status onbekend. Controleer in Kantoor.");
    }
  }
  return (
    <>
      {suggested?.map((v) => (
        <div
          key={v.id}
          className="my-1 rounded bg-amber-50 p-2 text-sm text-amber-950"
        >
          <strong>
            {viewHint(v.start, v.end, now)} · {time(v.start)}
          </strong>{" "}
          {v.address}
        </div>
      ))}
      {!!visits.length && (
        <details className="my-2 text-sm text-slate-800">
          <summary className="cursor-pointer font-semibold text-teal-800">
            Doorgeven aan Melvin
          </summary>
          <select
            aria-label="Controleer de afspraak"
            className="my-2 w-full border p-2"
            value={selection}
            onChange={(e) => {
              choose(e.target.value);
              setResult("");
            }}
          >
            <option value="">Controleer kijker en afspraak</option>
            {visits.map((v) => (
              <option key={v.id} value={v.id}>
                {suggested?.some((s) => s.id === v.id) ? "★ " : ""}
                {time(v.start)} · {v.address}
              </option>
            ))}
          </select>
          <select
            aria-label="Bericht"
            className="w-full border p-2"
            value={option}
            onChange={(e) => {
              setOption(e.target.value);
              setResult("");
            }}
          >
            <option value="">Kies bericht</option>
            {[
              "5",
              "10",
              "15",
              "Komt niet",
              "Kan adres niet vinden",
              "Graag terugbellen",
              "Dringend",
            ].map((x) => (
              <option key={x} value={x}>
                {Number(x) ? x + " minuten later" : x}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!current || !option || !!result}
            className="my-2 rounded bg-teal-800 px-3 py-2 text-white disabled:opacity-40"
            onClick={send}
          >
            Doorgeven
          </button>
          <div role="status">{result}</div>
        </details>
      )}
    </>
  );
}
