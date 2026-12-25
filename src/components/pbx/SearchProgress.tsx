"use client";
import { useEffect, useState } from "react";
import type { Progress } from "@/lib/profile/searchProgress";
export default function SearchProgress({ contactId }: { contactId: number }) {
  const [record, setRecord] = useState<Progress | null>(null);
  useEffect(() => {
    let ctrl: AbortController | undefined;
    async function check() {
      ctrl?.abort();
      const controller = (ctrl = new AbortController());
      try {
        const r = await fetch(
          "/api/calls/progress?contact=" + encodeURIComponent(contactId),
          { cache: "no-store", signal: controller.signal },
        );
        const data = r.ok ? await r.json() : null;
        if (!controller.signal.aborted) setRecord(data);
      } catch {
        if (!controller.signal.aborted) setRecord(null);
      }
    }
    void check();
    window.addEventListener("focus", check);
    return () => {
      ctrl?.abort();
      window.removeEventListener("focus", check);
    };
  }, [contactId]);
  if (!record) return null;
  return (
    <section className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-800">
      <p className="text-xs font-medium text-emerald-800">
        Zoekafspraak · gesprek van {record.when}
      </p>
      <h3 className="font-semibold">{record.title}</h3>
      <p>{record.description}</p>
      {record.preference && (
        <p>
          <strong>Toen besproken</strong> — {record.preference}
        </p>
      )}
      {(record.priority || record.similar) && (
        <div className="space-y-1 border-t border-emerald-200 pt-2">
          <p className="text-xs font-medium text-emerald-800">
            Toezeggingen uit het gesprek
          </p>
          {record.priority && <p>{record.priority}</p>}
          {record.similar && <p>{record.similar}</p>}
        </div>
      )}
    </section>
  );
}
