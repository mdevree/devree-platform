"use client";
import { useState } from "react";

export default function VoorstelIntrekken({
  projectId,
  proposalId,
  naam,
  onDone,
}: {
  projectId: string;
  proposalId: string;
  naam: string;
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function revoke() {
    if (
      !confirm(
        "Voorstel voor " +
          naam +
          " intrekken? De klantlink sluit direct. Het dossier en de historie blijven bewaard.",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await fetch(
        `/api/projecten/${projectId}/otd/voorstellen/${proposalId}/intrekken`,
        { method: "POST" },
      );
      if (!r.ok) throw new Error((await r.json()).error);
      if (onDone) onDone();
      else location.reload();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Intrekken mislukt");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className="text-sm font-semibold text-red-700 hover:underline disabled:opacity-50"
      onClick={revoke}
      disabled={busy}
    >
      {busy ? "Bezig…" : "Voorstel intrekken"}
    </button>
  );
}
