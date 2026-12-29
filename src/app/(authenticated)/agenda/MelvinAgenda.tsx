"use client";
import { useEffect, useState } from "react";
type Check = {
  id: number;
  start: number;
  kind: string | null;
  status: string | null;
  reason: string;
  project: string;
  suggestion: boolean;
  code: string;
  contact: number | null;
};
type State = {
  fresh: boolean;
  at: number;
  result: Check[];
  missing: Pick<Check, "id" | "start" | "status" | "kind">[];
};
const format = (s: number) =>
  new Date(s * 1000).toLocaleString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    dateStyle: "medium",
    timeStyle: "short",
  });
export default function MelvinAgenda() {
  const [data, setData] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("Straks");
  useEffect(() => {
    let live = true;
    async function read() {
      try {
        const r = await fetch("/api/agenda/ical", { cache: "no-store" });
        if (!r.ok) throw Error();
        const state = await r.json();
        if (live) {
          setData(state);
          setFailed(false);
        }
      } catch {
        if (live) setFailed(true);
      }
    }
    void read();
    const timer = setInterval(read, 300000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  if (failed || data?.fresh === false)
    return (
      <p className="mb-3 text-sm text-amber-800">
        Melvins iCal is niet actueel. Controleer de planning in Realworks.
      </p>
    );
  if (!data) return null;
  const upcoming = data.result.filter((r) => r.start >= data.at);
  const attention = (r: Check) =>
    [
      "Alleen iCal",
      "Afwijkende afspraak",
      "Relatie controleren",
      "Project controleren",
    ].includes(r.reason) || r.suggestion;
  const shown =
    filter === "Straks"
      ? upcoming
      : filter === "Controleren"
        ? data.result.filter(attention)
        : [...data.result].reverse();
  return (
    <details className="mb-4 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
      <summary className="cursor-pointer">
        <strong>Melvins Realworks-agenda</strong> · {format(data.at)} ·{" "}
        {upcoming.length} komende afspraken in iCal ·{" "}
        {upcoming.filter(attention).length + data.missing.length} te controleren
      </summary>
      <p className="mt-3">
        Alleen Melvin. iCal geeft de tijden door. Status, relatie en project
        komen uit de Realworks-koppeling. Een ontbrekende afspraak kan nog
        doorgaan.
      </p>
      {data.missing.map((r) => (
        <p key={r.id} className="mt-2 text-amber-800">
          Alleen in Kantoor binnen 90 dagen · {format(r.start)} · {r.kind} ·{" "}
          {r.status} · #{r.id}
        </p>
      ))}
      <select
        aria-label="Periode van de agendacontrole"
        className="my-3 rounded border p-1"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option value="Straks">Komende afspraken</option>
        <option value="Controleren">Controleren in de hele feed</option>
        <option value="Alles">Hele feed</option>
      </select>
      <div className="max-h-80 overflow-y-auto">
        {shown.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap gap-x-3 gap-y-1 border-t py-2"
          >
            <span>
              {format(r.start)} · {r.kind || "Afspraak"} #{r.id}
            </span>
            <span>{r.status}</span>
            {r.contact ? (
              <a
                className="text-primary underline"
                href={
                  "https://connect.devreemakelaardij.nl/s/contacts/view/" +
                  r.contact
                }
                target="_blank"
                rel="noreferrer"
              >
                Relatie in Mautic
              </a>
            ) : (
              <span
                className={attention(r) ? "text-amber-800" : "text-gray-500"}
              >
                {r.reason}
              </span>
            )}
            {r.project ? (
              <a
                className="text-primary underline"
                href={"/projecten/" + encodeURIComponent(r.project)}
              >
                {r.suggestion ? "Voorstel controleren" : "Project"} {r.code}
              </a>
            ) : (
              r.code && <span>{r.code}</span>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
