"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
const url = "/api/opvolging/move";
const field = "w-full rounded-lg border border-slate-300 p-3 text-base";
const btn =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-40";
const date = (v: string) =>
  new Date(v).toLocaleString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    dateStyle: "medium",
    timeStyle: "short",
  });
type Item = {
  id: string;
  contactId: number | null;
  version: number;
  due: string;
  state: string;
  reason: string;
  subject: string | null;
  body: string | null;
  until: string | null;
  recipient: { clientName: string; clientEmail: string } | null;
  events: {
    sourceKey: string;
    received: string;
    address: string;
    city: string;
    moments: string[];
  }[];
  changes: {
    version: number;
    action: string;
    actor: string;
    createdAt: string;
  }[];
};
function Case({ c, refresh }: { c: Item; refresh: () => Promise<void> }) {
  const [body, setBody] = useState(c.body || ""),
    [subject, setSubject] = useState(c.subject || ""),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const control = c.state === "controle",
    open = ["wachten", "schrijven", "controle", "nakijken"].includes(c.state);
  const dirty = body !== c.body || subject !== c.subject;
  async function act(action: string) {
    if (busy) return;
    if (
      action === "send" &&
      !confirm(
        "Heb je de serviceafspraak en de ontvanger gecontroleerd en wil je deze versie nu via Mautic versturen aan " +
          c.recipient?.clientEmail +
          "?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: c.id,
          version: c.version,
          action,
          subject,
          body,
          feedback,
          reason: c.reason,
        }),
      });
      const data = await r.json();
      if (!r.ok) setError(data.error || "Controleer de actuele status.");
      await refresh();
    } catch {
      setError(
        "Geen bevestiging ontvangen. Controleer de status voordat je verdergaat.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <article
      className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      id={c.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="rounded-full bg-emerald-50 px-3 py-1 text-sm text-emerald-900">
          {c.state} · v{c.version}
        </strong>
        {c.contactId && (
          <a
            href={
              "https://connect.devreemakelaardij.nl/s/contacts/view/" +
              c.contactId
            }
            className="text-sm underline"
            target="_blank"
            rel="noreferrer"
          >
            Profiel in Mautic ↗
          </a>
        )}
      </div>
      {c.events.map((e, i) => (
        <div key={i} className="mt-4">
          <h2 className="text-lg font-semibold">
            {e.address}, {e.city}
          </h2>
          <p className="text-sm text-slate-500">
            {e.sourceKey} · aangevraagd {date(e.received)}
          </p>
          <p className="text-sm">
            Voorkeur{" "}
            {e.moments.map((m) => m.replace("T", " om ")).join(" · ") ||
              "onbekend"}
          </p>
        </div>
      ))}
      <p className="my-4 whitespace-pre-line">{c.reason}</p>
      {c.state === "wachten" && <strong>Beoordelen vanaf {date(c.due)}</strong>}
      {control && c.until && (
        <p className="mb-3 text-sm">
          Voor {c.recipient?.clientName} · {c.recipient?.clientEmail}
          <br />
          Geldig tot {date(c.until)}. Controleer of deze service is afgesproken.
        </p>
      )}
      <fieldset disabled={busy} className="space-y-3">
        {control && (
          <>
            <input
              aria-label="Onderwerp"
              className={field}
              value={subject}
              maxLength={120}
              onChange={(e) => setSubject(e.target.value)}
            />
            <textarea
              aria-label="Bericht"
              className={field}
              value={body}
              rows={10}
              maxLength={2200}
              onChange={(e) => setBody(e.target.value)}
            />
            {dirty ? (
              <button className={btn} onClick={() => act("edit")}>
                Bewaar als nieuwe versie
              </button>
            ) : (
              <button
                className="rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-40"
                disabled={!!feedback || !c.recipient?.clientEmail}
                onClick={() => act("send")}
              >
                Akkoord en versturen
              </button>
            )}
          </>
        )}
        {open && c.contactId && (
          <>
            <textarea
              aria-label="Aanwijzing"
              rows={2}
              placeholder="Wat moet anders in het concept?"
              className={field}
              value={feedback}
              maxLength={1500}
              onChange={(e) => setFeedback(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button
                className={btn}
                disabled={control && dirty}
                onClick={() => act(feedback.trim() ? "rewrite" : "refresh")}
              >
                {feedback.trim() ? "Verwerk feedback" : "Opnieuw beoordelen"}
              </button>
              <button className={btn} onClick={() => act("wait")}>
                Twee dagen wachten
              </button>
            </div>
          </>
        )}
        {open && (
          <button className={btn} onClick={() => act("skip")}>
            Deze ronde overslaan
          </button>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <details className="mt-4 text-sm text-slate-600">
        <summary>Geschiedenis</summary>
        {c.changes.map((v) => (
          <p key={v.version}>
            {date(v.createdAt)} · v{v.version} · {v.action} · {v.actor}
          </p>
        ))}
      </details>
    </article>
  );
}
export default function MovePage() {
  const [items, setItems] = useState<Item[] | null>(null),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw Error();
      setItems(await res.json());
      setError("");
    } catch {
      setError(
        "De gegevens zijn niet beschikbaar. Controleer of je bent ingelogd als beoordelaar.",
      );
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (items && location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [items]);
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-7 text-slate-800">
      <Link href="/opvolging" className="text-sm underline">
        ← Opvolging
      </Link>
      <h1 className="text-3xl font-semibold">Move-aanvragen</h1>
      <p>
        Een aanvraag bevestigt nog geen bezoek. Bekijk de aanleiding en de
        laatste klantcontacten voordat je een mail goedkeurt.
      </p>
      <button className={btn} onClick={() => void refresh()}>
        Vernieuwen
      </button>
      {error ? (
        <p role="alert">{error}</p>
      ) : items === null ? (
        <p>Laden…</p>
      ) : items.length ? (
        items.map((c) => (
          <Case key={c.id + c.version} c={c} refresh={refresh} />
        ))
      ) : (
        <p>Geen aanvragen gevonden.</p>
      )}
    </main>
  );
}
