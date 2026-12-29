"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { CheckResult, SimilarProject } from "@/lib/projectDuplicates";
import { STATUS_LABELS } from "@/lib/projectTypes";

export default function ProjectCheck({
  query,
  code,
  conflict,
  onActivate,
  onResult,
}: {
  query: string;
  code: string;
  conflict: CheckResult | null;
  onResult: (value: CheckResult) => void;
  onActivate: (p: SimilarProject) => Promise<void>;
}) {
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!query || conflict) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/projecten/controle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: query,
          signal: ctrl.signal,
        });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!ctrl.signal.aborted) onResult(data);
      } catch {
        if (!ctrl.signal.aborted) setFailed(true);
      }
    }, 350);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [query, conflict, onResult]);
  const check = conflict;
  if (!check?.matches.length)
    return failed ? (
      <p className="mb-3 text-sm text-amber-900">
        Bij opslaan controleren we opnieuw of dit project al bestaat.
      </p>
    ) : null;
  const hard = !check.separate;
  return (
    <section
      aria-label="Bestaande projecten"
      className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-gray-800"
    >
      <p role="status" className="font-semibold">
        {hard
          ? "Deze Realworks-code is al in gebruik"
          : "Is dit dezelfde opdracht?"}
      </p>
      <div className="divide-y divide-amber-200">
        {check.matches.map((p) => {
          const canActivate =
            p.lead &&
            (!hard ||
              (p.reason === "code" &&
                check.matches.filter((row) => row.reason === "code").length ===
                  1)) &&
            (!p.code || !code || p.reason === "code");
          return (
            <div key={p.id} className="py-2">
              <p className="break-words font-medium">{p.name}</p>
              <p className="mb-2 text-xs">
                {[
                  p.place,
                  p.code,
                  STATUS_LABELS[p.status || ""] || p.status || "Fase onbekend",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  className="font-medium text-primary underline"
                  href={"/projecten/" + encodeURIComponent(p.id)}
                  target="_blank"
                  rel="noopener"
                >
                  Dossier openen ↗
                </Link>
                {canActivate && chosen !== p.id && (
                  <button
                    type="button"
                    className="rounded border border-primary bg-white px-3 py-1 text-primary"
                    onClick={() => setChosen(p.id)}
                  >
                    Lead activeren
                  </button>
                )}
              </div>
              {canActivate && chosen === p.id && (
                <div className="mt-2">
                  <p>
                    Alleen de fase van deze lead verandert. De invoer in dit
                    formulier vervalt.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="rounded bg-primary px-3 py-2 text-white"
                      onClick={() => void onActivate(p)}
                    >
                      Op Actief zetten en openen
                    </button>
                    <button type="button" onClick={() => setChosen(null)}>
                      Terug
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {hard ? (
        <p>Open het bestaande dossier of corrigeer de code.</p>
      ) : (
        <label className="flex items-start gap-2 border-t border-amber-200 pt-2">
          <input
            type="checkbox"
            key={check.separate}
            name="separateFrom"
            required
            value={check.separate!}
            className="mt-1"
          />
          Dit is een afzonderlijke opdracht. Maak een nieuw project aan.
        </label>
      )}
    </section>
  );
}
