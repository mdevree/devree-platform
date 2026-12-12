"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { channels, type Origin } from "@/lib/office/source";
export default function Herkomst({
  projectId,
  origin,
  version,
}: {
  projectId: string;
  origin: Origin;
  version: number;
}) {
  const [value, setValue] = useState(origin),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const router = useRouter();
  async function save() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/opvolging/herkomst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, version, origin: value }),
      });
      if (!r.ok) throw Error((await r.json()).error);
      router.refresh();
      setError("Bron opgeslagen.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Opslaan niet bevestigd.");
    } finally {
      setBusy(false);
    }
  }
  const input = "block w-full rounded border bg-white p-2 text-base";
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer font-medium text-primary">
        Bron bevestigen of corrigeren
      </summary>
      <fieldset disabled={busy} className="space-y-2 py-2">
        <label className="block">
          Hoe kwam deze aanvraag binnen?
          <select
            className={input}
            value={value.channel}
            onChange={(e) => setValue({ ...value, channel: e.target.value })}
          >
            {channels.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block">
          Waarom koos de klant ons? Alleen wat de klant zei.
          <input
            className={input}
            maxLength={240}
            value={value.reason}
            onChange={(e) => setValue({ ...value, reason: e.target.value })}
          />
        </label>
        <label className="block">
          Bron en datum, zonder privégegevens
          <input
            className={input}
            placeholder="Bijvoorbeeld gespreksverslag 8 december"
            maxLength={190}
            value={value.evidence}
            onChange={(e) => setValue({ ...value, evidence: e.target.value })}
          />
        </label>
        <button
          type="button"
          className="rounded bg-primary px-4 py-2 text-white"
          onClick={save}
        >
          Bron vastleggen
        </button>
      </fieldset>
      <p role="status">{error}</p>
    </details>
  );
}
