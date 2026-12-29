"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Options } from "@/lib/office/rollout";
import { useSearchParams } from "next/navigation";
import { labels, type Step } from "@/lib/office/notes";
type Item = {
  id: string;
  title: string;
  kind: string;
  body: string;
  owner: string;
  due: string | null;
  state: string;
  version: number;
  appointmentId: string | null;
  taskId: string | null;
  projectId: string | null;
  summary: string | null;
  sourceOk: boolean;
  question: string | null;
  evidence: string;
};
type Change = {
  id: number;
  actor: string;
  action: string;
  source: string;
  domain: string;
  createdAt: string;
  changes: Record<string, { van: unknown; naar: unknown }>;
};
type Data = {
  rows: Item[];
  changes: Change[];
  count: number;
  admin: boolean;
  enabled: boolean;
  options: Options | null;
};
function date(value: string) {
  return new Date(value).toLocaleString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
const btn =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40";
const primary =
  "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";
const field = (v: unknown) =>
  v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);
function History({ items }: { items: Change[] }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Wijzigingen ({items.length})</h2>
      {items.map((c) => (
        <details key={c.id} className="rounded-lg border bg-white p-3 text-sm">
          <summary className="cursor-pointer">
            {date(c.createdAt)} · {c.actor} · {c.domain} · {c.action}
          </summary>
          <p className="mt-2 break-all text-xs text-gray-500">
            Bron {c.source}
          </p>
          {Object.entries(c.changes).map(([k, v]) => (
            <div key={k} className="mt-3">
              <b>{k}</b>
              <div className="grid gap-2 whitespace-pre-wrap break-words md:grid-cols-2">
                <p className="rounded bg-orange-50 p-2">
                  Voor · {field(v.van)}
                </p>
                <p className="rounded bg-emerald-50 p-2">
                  Na · {field(v.naar)}
                </p>
              </div>
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
function Card({ row, refresh }: { row: Item; refresh: () => Promise<void> }) {
  const [body, setBody] = useState(row.body),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const edited = body !== row.body,
    waiting = row.state === "wachten",
    approved = row.state === "goedgekeurd",
    locked = ["afgerond", "afgewezen", "rust"].includes(row.state);
  const blocked = !row.sourceOk || (row.kind === "seller" && !row.summary);
  async function apply(cmd: string) {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/opvolging", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cmd, id: row.id, version: row.version, body }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      if (cmd === "overname") {
        await navigator.clipboard.writeText(d.body);
        setCopied(true);
        setMsg(
          "Tekst gekopieerd. Controleer ontvanger en bijlagen in je eigen mailprogramma.",
        );
      }
      await refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Actie niet bevestigd.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-3 rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <b className="rounded bg-slate-100 px-2 py-1 uppercase">{row.state}</b>
        <span>
          {row.owner} · versie {row.version}
        </span>
      </div>
      <h2 className="break-words text-lg font-semibold">{row.title}</h2>
      <p className="text-sm">
        {row.kind === "seller"
          ? "Verkopersupdate"
          : row.kind === "question"
            ? "Voorstelreactie"
            : labels[row.kind as Step["kind"]]}
        {row.due && " · " + date(row.due)}
      </p>
      <div className="flex flex-wrap gap-4 text-sm text-primary underline">
        {row.appointmentId && (
          <Link href={"/agenda?afspraak=" + row.appointmentId}>Afspraak</Link>
        )}
        {row.projectId && (
          <Link href={"/projecten/" + row.projectId}>Project</Link>
        )}
        <Link href={"/opvolging?id=" + row.id}>Historie</Link>
      </div>
      {row.state === "rust" && (
        <button
          className={btn}
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Is de contactbeperking aantoonbaar vervallen of verkeerd ingevoerd? Dit wordt vastgelegd.",
              )
            )
              void apply("afronden");
          }}
        >
          Rust beëindigen
        </button>
      )}
      {row.question && (
        <p className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3">
          {row.question}
        </p>
      )}
      {!locked && (
        <>
          {blocked && (
            <p className="rounded bg-amber-50 p-3 text-sm">
              Controleer de bron, eventuele rustafspraak of synchronisatie.
              Vrijgave geblokkeerd.
            </p>
          )}
          {row.state === "controle" && (
            <p className="break-words text-sm">
              Controle nodig ·{" "}
              {row.kind === "question"
                ? "Controleer de laatste reactie bij het voorstel"
                : row.evidence}
            </p>
          )}
          {row.summary && row.summary !== body && (
            <details
              className="rounded bg-slate-50 p-3 text-sm"
              open={row.state === "controle"}
            >
              <summary>Laatste bevestigde reacties</summary>
              <p className="my-2 whitespace-pre-wrap">{row.summary}</p>
              <button
                disabled={busy}
                className={btn}
                onClick={() => setBody(row.summary!)}
              >
                Deze samenvatting gebruiken
              </button>
            </details>
          )}
          {!waiting && (
            <details open={!!row.body}>
              <summary className="cursor-pointer text-sm font-medium">
                Concepttekst
              </summary>
              <textarea
                disabled={busy}
                className="mt-2 w-full rounded border p-3"
                aria-label="Concepttekst"
                rows={7}
                maxLength={8000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <p className="text-xs text-gray-600">
                Controleer ontvanger, feiten en bijlagen. Goedkeuren verzendt
                niets. Tekst wijzigen vraagt opnieuw goedkeuring.
              </p>
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            {edited && (
              <button
                className={btn}
                disabled={busy}
                onClick={() => apply("bewaren")}
              >
                Wijziging bewaren
              </button>
            )}
            {!waiting && body.trim() && (!approved || edited) && (
              <button
                disabled={blocked || busy}
                className={primary}
                onClick={() => apply("goedkeuren")}
              >
                Goedkeuren zonder verzenden
              </button>
            )}
            {!edited && approved && (
              <button
                className={primary}
                disabled={blocked || busy}
                onClick={() => apply("overname")}
              >
                {copied ? "Nogmaals kopiëren" : "Tekst kopiëren"}
              </button>
            )}
            {row.kind !== "seller" && (
              <button
                className={btn}
                disabled={busy || edited}
                onClick={() => apply(waiting ? "hervatten" : "wachten")}
              >
                {waiting ? "Zelf oppakken" : "Wacht op klant"}
              </button>
            )}
            {(row.kind !== "seller" || approved) && (
              <button
                className={btn}
                disabled={busy || edited}
                onClick={() => {
                  if (
                    confirm(
                      "Bevestig dat dit buiten het platform is afgehandeld.",
                    )
                  )
                    void apply("afronden");
                }}
              >
                Zelf afgehandeld
              </button>
            )}
            <button
              className={btn}
              disabled={busy || edited}
              onClick={() => {
                if (
                  confirm("Dit punt afwijzen en de eventuele taak archiveren?")
                )
                  void apply("afwijzen");
              }}
            >
              Afwijzen
            </button>
          </div>
        </>
      )}
      {locked && row.body && <p className="whitespace-pre-wrap">{row.body}</p>}
      <p role="status" className="text-sm font-medium">
        {msg}
      </p>
    </article>
  );
}
export default function Opvolging() {
  const query = useSearchParams(),
    key = query.toString(),
    [data, setData] = useState<Data | null>(null),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/opvolging?" + key, { cache: "no-store" });
      if (!r.ok) throw Error();
      setData(await r.json());
      setError("");
    } catch {
      setError("Overzicht niet bijgewerkt. Ververs de pagina.");
    }
  }, [key]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  async function configure(patch: Partial<Options>) {
    const res = await fetch("/api/opvolging", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cmd: "instellen",
        options: { ...data?.options, ...patch },
      }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Instelling niet bevestigd. Ververs de pagina.");
      return;
    }
    await refresh();
  }
  const page = Number(query.get("pagina")) || 1;
  function url(p: number) {
    const q = new URLSearchParams(key);
    q.set("pagina", String(p));
    return "/opvolging?" + q;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-20">
      <h1 className="text-2xl font-semibold">Opvolging</h1>
      <p className="text-sm text-gray-600">
        Interne taken en concepten. Er wordt hier niets naar klanten gestuurd.
      </p>
      <nav className="flex flex-wrap gap-2">
        {[
          ["", "Aan zet"],
          ["wacht", "Wachten en rust"],
          ["archief", "Afgehandeld"],
        ].map(([k, v]) => (
          <Link
            className={(query.get("lijst") || "") === k ? primary : btn}
            key={k}
            href={"/opvolging?lijst=" + k}
          >
            {v}
          </Link>
        ))}
        <Link className={btn} href="/opvolging/move">Bezichtigingen &amp; Move</Link>
        <Link className={btn} href="/opvolging/evaluatie">
          Evaluatie
        </Link>
        <Link className={btn} href="/opvolging/herkomst">
          Herkomst
        </Link>
      </nav>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Laden…</p>}
      {data && (
        <>
          <p className="text-sm">
            {data.count} {data.count === 1 ? "resultaat" : "resultaten"}
          </p>
          {data.rows.map((r) => (
            <Card row={r} key={r.id + ":" + r.version} refresh={refresh} />
          ))}
          {page > 1 && (
            <Link className={btn} href={url(page - 1)}>
              Vorige
            </Link>
          )}
          {page * 30 < data.count && (
            <Link className={btn} href={url(page + 1)}>
              Volgende
            </Link>
          )}
          {query.get("id") && <History items={data.changes} />}
          {data.admin && (
            <details>
              <summary className="cursor-pointer">
                Proef en achtergrondcontrole
              </summary>
              {data.options && (
                <div className="my-3 space-y-3 rounded border bg-white p-3 text-sm">
                  <p>
                    Alleen voor nieuwe voorstellen. Eigen invoer en bestaande
                    acties blijven behouden.
                  </p>
                  {(["notes", "seller"] as const).map((k) => (
                    <label
                      key={k}
                      className="flex flex-wrap justify-between gap-2"
                    >
                      {k === "notes"
                        ? "Acties uit notities"
                        : "Reacties voor verkoper"}
                      <select
                        className="rounded border p-1"
                        value={data.options![k]}
                        onChange={(e) =>
                          void configure({ [k]: e.target.value })
                        }
                      >
                        <option value="meten">Alleen meten</option>
                        <option value="proef">Alleen Melvin</option>
                        <option value="kantoor">Hele kantoor</option>
                      </select>
                    </label>
                  ))}
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={data.options.questions}
                      onChange={(e) =>
                        void configure({ questions: e.target.checked })
                      }
                    />{" "}
                    Actie bij een vraag over een voorstel
                  </label>
                </div>
              )}
              <button
                className={btn}
                onClick={async () => {
                  const r = await fetch("/api/opvolging", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      cmd: "automatisch",
                      enabled: !data.enabled,
                    }),
                  });
                  if (r.ok) await refresh();
                  else setError("Wijziging niet bevestigd.");
                }}
              >
                {data.enabled
                  ? "Controle van wachtende acties pauzeren"
                  : "Controle hervatten"}
              </button>
            </details>
          )}
        </>
      )}
    </div>
  );
}
