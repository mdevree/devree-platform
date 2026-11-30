"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";

export function OfficeNote({ callId, userId }: { callId: string; userId: string }) {
  const router = useRouter();
  const key = "office-call-note:" + userId + ":" + callId;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const pending = useRef(false);
  const requestId = useRef("");
  useEffect(() => {
    try {
      const draft = JSON.parse(sessionStorage.getItem(key) || "null");
      if (draft && typeof draft.text === "string" && typeof draft.id === "string") {
        setNote(draft.text); requestId.current = draft.id; setSubmitted(draft.submitted === true);
      }
    } catch { /* The form also works without session storage. */ }
  }, [key]);
  function remember(text: string, sent: boolean) {
    if (!requestId.current) requestId.current = crypto.randomUUID();
    try { sessionStorage.setItem(key, JSON.stringify({ text, id: requestId.current, submitted: sent })); } catch {}
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || !note.trim()) return;
    pending.current = true; setBusy(true); setMessage("");
    remember(note, true); setSubmitted(true);
    try {
      const res = await fetch('/api/calls/' + encodeURIComponent(callId) + '/notes', { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, requestId: requestId.current }) });
      if (!res.ok) throw Error(res.status === 401 ? "Log opnieuw in en probeer dezelfde notitie opnieuw." : "Opslag niet bevestigd. Probeer dezelfde notitie opnieuw.");
      const result = await res.json();
      if (!result.success || !result.note?.id) throw Error("Opslag niet bevestigd.");
      setNote(""); setSubmitted(false); requestId.current = "";
      try { sessionStorage.removeItem(key); } catch {}
      setMessage("Notitie opgeslagen bij dit kantoorgesprek."); router.refresh();
    } catch (error) {
      setMessage(error instanceof Error && error.name !== "TypeError" ? error.message : "Verbinding onderbroken. Probeer dezelfde notitie opnieuw.");
    } finally { pending.current = false; setBusy(false); }
  }
  return <form onSubmit={save} className="space-y-2"><label className="block font-semibold" htmlFor="office-note">Notitie toevoegen</label>
    <textarea id="office-note" className="block min-h-24 w-full rounded-lg border p-3" value={note} maxLength={10000} readOnly={submitted} onChange={e => { setNote(e.target.value); remember(e.target.value, false); }}/>
    <button className="min-h-11 rounded-lg bg-primary px-4 text-white disabled:opacity-50" disabled={busy || !note.trim()}>{busy ? "Bezig met opslaan…" : submitted ? "Opslag opnieuw controleren" : "Opslaan bij deze oproep"}</button>
    <p role="status" className="text-sm">{message}</p></form>;
}
