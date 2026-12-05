"use client";

import { useId, useRef, useState } from "react";
import { PencilSquareIcon } from "@heroicons/react/24/outline";
import { teamPhone } from "@/lib/whatsappTeamDraft";
import { isWhatsAppDraftId, whatsappDraftPath } from "@/lib/whatsappDraftLinks";

type Props = {
  label?: string;
  recipient?: { name: string; phone: string; contactId?: number; conversationId?: string };
  initialText?: string;
  onSaved?: () => void;
};

export default function TeamDraftButton({ label = "Nieuw concept", recipient, initialText, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [phone, setPhone] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [link, setLink] = useState("");
  const number = teamPhone(phone);

  function open() {
    dialog.current?.querySelector("form")?.reset();
    setPhone(recipient?.phone ?? "");
    setText(initialText ?? "");
    setError("");
    setSaved(false);
    setLink("");
    dialog.current?.showModal();
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !number || !text.trim()) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setLink("");
    try {
      const response = await fetch("/api/whatsapp/concepten", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...recipient, name: recipient?.name ?? form.get("name"), phone: number, body: text }),
      });
      const result = await response.json();
      if (isWhatsAppDraftId(result.id)) setLink(whatsappDraftPath(result.id));
      if (!response.ok) {
        setError(result.error || "Opslaan mislukt. Probeer het opnieuw.");
        return;
      }
      setSaved(true);
      onSaved?.();
    } catch {
      setError("Opslaan kon niet worden bevestigd. Controleer de conceptenlijst.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={open}
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-primary/30 bg-white px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/5">
        <PencilSquareIcon className="size-4 shrink-0" aria-hidden="true" />
        {label}
      </button>
      <dialog ref={dialog} aria-labelledby={title} onCancel={(e) => { if (busy) e.preventDefault(); }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg rounded-xl bg-white p-5 text-gray-900 shadow-xl backdrop:bg-gray-950/40">
        <h2 id={title} className="mb-2 text-lg font-semibold">WhatsApp-concept voor kantoor</h2>
        {saved ? (
          <div className="space-y-4">
            <p role="status">Het concept voor {number} staat klaar voor je collega’s. Er is niets verstuurd.</p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a className="font-semibold text-primary underline" href={link}>Concept bekijken</a>
              <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg bg-primary px-4 py-2 text-white">Sluiten</button>
            </div>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <p className="text-sm text-gray-600">Collega’s kunnen dit bericht controleren en aanpassen. Versturen gebeurt apart.</p>
            <fieldset className="space-y-3" disabled={busy}>
              {recipient ? (
                <p className="break-words rounded-lg bg-gray-50 p-3 text-sm">
                  {recipient.name && <><strong>{recipient.name}</strong> · </>}{number || phone}
                </p>
              ) : (
                <>
                  <label className="block text-sm font-medium">Naam ontvanger (optioneel)
                    <input name="name" maxLength={191} className="mt-1 block w-full rounded-lg border border-gray-300 p-2.5 text-base" />
                  </label>
                  <label className="block text-sm font-medium">WhatsApp-nummer
                    <input type="tel" value={phone} required onChange={(e) => { setPhone(e.target.value); setError(""); setLink(""); }}
                      placeholder="06 12345678" className="mt-1 block w-full rounded-lg border border-gray-300 p-2.5 text-base" />
                  </label>
                </>
              )}
              {phone && !number && <p role="alert" className="text-sm text-red-700">Controleer het nummer. Gebruik voor buitenlandse nummers de landcode.</p>}
              <label className="block text-sm font-medium">Conceptbericht
                <textarea value={text} onChange={(e) => setText(e.target.value)} required maxLength={10000} rows={6}
                  className="mt-1 block w-full rounded-lg border border-gray-300 p-3 text-base font-normal" />
              </label>
              {error && <p role="alert" className="text-sm text-red-700">{error} {link && <a className="font-semibold underline" href={link} target="_blank" rel="noopener noreferrer">Bestaand concept bekijken</a>}</p>}
              <div className="flex flex-wrap justify-end gap-2 text-sm font-semibold">
                <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 px-3">Annuleren</button>
                <button type="submit" disabled={!number || !text.trim() || busy}
                  className="min-h-11 rounded-lg bg-primary px-4 text-white disabled:opacity-50">
                  {busy ? "Opslaan…" : "Concept klaarzetten"}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </dialog>
    </>
  );
}
