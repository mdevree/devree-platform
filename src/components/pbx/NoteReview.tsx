"use client";
import { useEffect, useState } from "react";
import {
  choices,
  isRating,
  splitConcept,
  type Rating,
} from "@/lib/profile/review";
type Review = {
  linked: boolean;
  version: string;
  revision: string | null;
  rating: Rating | null;
};
export default function NoteReview({
  callId,
  note,
}: {
  callId: string;
  note: string;
}) {
  const url = "/api/calls/review?callId=" + encodeURIComponent(callId);
  const [record, setRecord] = useState<Review | null>(null);
  const [choice, setChoice] = useState<Rating | "">("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  useEffect(() => {
    if (!splitConcept(note)) return;
    const control = new AbortController();
    async function fetchReview() {
      const response = await fetch(url, {
        signal: control.signal,
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = await response.json();
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(note),
      );
      if (
        control.signal.aborted ||
        Array.from(new Uint8Array(hash), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("") !== data.note
      )
        return;
      setRecord(data);
      setChoice(data.rating ?? "");
    }
    void fetchReview().catch(() => {});
    return () => control.abort();
  }, [url, note]);
  if (!record) return null;
  async function save() {
    if (!record || !isRating(choice)) return;
    setStatus("saving");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision: record.revision,
          version: record.version,
          rating: choice,
        }),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (data.rating !== choice || !data.revision) throw Error();
      setRecord({ ...record, rating: choice, revision: data.revision });
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }
  return (
    <div className="mt-2 border-t border-current/20 pt-2 text-xs">
      <label className="block font-medium">
        Klopt de notitie, inclusief het vervolg?
        <select
          value={choice}
          disabled={status === "saving"}
          onChange={(event) => {
            const value = event.target.value;
            setChoice(isRating(value) ? value : "");
            setStatus("idle");
          }}
          className="mt-1 block w-full rounded border bg-white p-1 text-slate-900"
        >
          <option value="">Kies een beoordeling</option>
          {Object.entries(choices).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-1">
        {record.linked
          ? "Bij ‘Klopt’ kan dit gesprek tot 30 dagen na de beldatum op de klantkaart en bij terugbellen verschijnen."
          : "Alleen beoordeling van de tekst. Geen klant gekoppeld."}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded border border-current px-2 py-1 disabled:opacity-50"
          onClick={save}
          disabled={!choice || choice === record.rating || status === "saving"}
        >
          Beoordeling opslaan
        </button>
        <span role="status">
          {status === "error"
            ? "Opslag niet bevestigd. Open de notitie opnieuw."
            : status === "saving"
              ? "Bezig…"
              : choice && choice === record.rating
                ? "Opgeslagen"
                : ""}
        </span>
      </div>
    </div>
  );
}
