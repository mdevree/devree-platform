"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

const labels = {
  urgent: "Dringende mail",
  today: "Vandaag",
  overdue: "Over tijd",
  review: "Ter controle",
  waiting: "Wacht op klant",
  mail: "Overige taxatiemail",
  auto: "Automatisch afgerond",
};
type Row = {
  id: string;
  title: string;
  taskKind?: string | null;
  status: string;
  updatedAt: string;
  createdAt: string;
  reviewGroup?: string;
  explanation?: string;
  source?: { subject: string; receivedAt?: string; archiveStatus: string };
  evidenceKey?: string;
  projectId?: string;
  dueDate?: string;
  completedAt?: string;
  assignee: { name: string };
  history: {
    id: string;
    explanation: string;
    previousStatus: string;
    nextStatus: string;
    createdAt: string;
  }[];
};
type Result = {
  topics: { name: string; count: number }[];
  counts: Record<string, number>;
  rows: Row[];
  last?: { at: string };
};
const date = (v: string) =>
  new Date(v).toLocaleString("nl-NL", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Amsterdam",
  });
export default function TaakOverzicht({
  filters = "",
  revision = 0,
  onChange,
  onOpen,
}: {
  filters?: string;
  revision?: number;
  onChange?: () => void;
  onOpen?: (id: string) => void;
}) {
  const [group, setGroup] = useState("");
  const [topic, setTopic] = useState("");
  const [search, setSearch] = useState("");
  const stored = group === "archive" || group === "lists";
  function select(key: string, name = "") {
    setGroup(group === key && topic === name ? "" : key);
    setTopic(name);
    setSearch("");
    setPage(1);
    setData(undefined);
  }
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Result>();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () =>
      fetch(
        "/api/taken/overzicht?" +
          filters +
          "&group=" +
          group +
          "&page=" +
          page +
          "&topic=" +
          encodeURIComponent(topic) +
          "&q=" +
          encodeURIComponent(search),
        { signal: controller.signal, cache: "no-store" },
      )
        .then(async (r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((value) => {
          if (!controller.signal.aborted) {
            setData(value);
            setError("");
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("De actuele taken konden niet worden geladen.");
        });
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [filters, group, page, revision, version, topic, search]);
  async function change(row: Row, status: string) {
    try {
      const response = await fetch("/api/taken", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status, expected: row.updatedAt }),
      });
      if (!response.ok) throw Error();
      if (page > 1 && data?.rows.length === 1) setPage(page - 1);
      setVersion((v) => v + 1);
      onChange?.();
    } catch {
      setError(
        "De taak is gewijzigd of kon niet worden opgeslagen. Ververs het overzicht.",
      );
    }
  }
  return (
    <section className="mb-5 rounded-xl border border-gray-200 bg-white p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Werkvoorraad</h2>
        <span className="text-xs text-gray-500">
          {data?.last?.at
            ? "Laatste controle " + date(data.last.at)
            : "Nog geen volledige controle"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
        {Object.entries(labels).map(([key, title]) => (
          <button
            key={key}
            type="button"
            aria-expanded={key === group}
            onClick={() => select(key)}
            className={
              "rounded-lg p-3 text-left " +
              (group === key
                ? "bg-primary text-white"
                : "bg-gray-50 hover:bg-gray-100")
            }
          >
            <strong className="block text-xl">
              {data?.counts[key] ?? "…"}
            </strong>
            {title}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          className="font-medium text-primary underline"
          aria-expanded={group === "lists"}
          onClick={() => select("lists")}
        >
          Controlelijsten ({data?.topics?.length ?? "…"})
        </button>
        <span className="text-gray-400">·</span>
        <button
          type="button"
          className="text-gray-600 underline"
          aria-expanded={group === "archive"}
          onClick={() => select("archive")}
        >
          Taakarchief
        </button>
      </div>
      {stored && (
        <div className="mt-3 rounded-lg bg-gray-50 p-3">
          <p className="mb-2">
            {group === "lists"
              ? "Deze punten moeten nog worden gecontroleerd. Kies een onderwerp of zoek op titel."
              : "Deze taken zijn apart bewaard. Archiveren bevestigt geen uitvoering."}
          </p>
          {group === "lists" && (
            <div className="mb-2 flex flex-wrap gap-2">
              {data?.topics?.map((t) => (
                <button
                  type="button"
                  key={t.name}
                  aria-pressed={topic === t.name}
                  className={
                    "rounded-md border px-2 py-1 " +
                    (topic === t.name ? "bg-primary text-white" : "bg-white")
                  }
                  onClick={() => {
                    setTopic(topic === t.name ? "" : t.name);
                    setPage(1);
                    setSearch("");
                  }}
                >
                  {t.name} ({t.count})
                </button>
              ))}
            </div>
          )}
          <input
            type="search"
            aria-label="Zoek op taaktitel"
            value={search}
            placeholder="Zoek op adres of taak"
            className="w-full rounded border p-2 sm:max-w-sm"
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
          <span className="ml-2">{data?.counts[group] ?? "…"} resultaten</span>
        </div>
      )}
      {error && (
        <p role="alert" className="pt-3 text-red-700">
          {error}
        </p>
      )}
      {group && data && (
        <div className="mt-4 divide-y divide-gray-100">
          {data.rows.length === 0 && <p>Geen taken in deze selectie.</p>}
          {data.rows.map((r) => (
            <article
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0 flex-1 break-words">
                <div className="font-medium">{r.title}</div>
                {r.taskKind?.startsWith("office_")&&<Link className="text-sm text-primary underline" href={"/opvolging?taak="+r.id}>Opvolging en concept</Link>}
                <div className="text-xs text-gray-500">
                  {stored && (
                    <>
                      {group === "lists" ? r.reviewGroup : "Archief"} ·{" "}
                      {date(r.createdAt)} ·{" "}
                    </>
                  )}
                  {r.assignee.name}
                  {r.completedAt
                    ? " · Afgerond " + date(r.completedAt)
                    : r.dueDate
                      ? " · " + date(r.dueDate)
                      : ""}
                </div>
                {r.explanation && (
                  <p className="mt-1 text-gray-700">{r.explanation}</p>
                )}
                {r.projectId && (
                  <Link
                    className="text-primary underline"
                    href={"/projecten/" + r.projectId}
                  >
                    Dossier openen
                  </Link>
                )}
                {(r.evidenceKey || r.history.length > 0) && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer">
                      Bron en historie
                    </summary>
                    {r.source ? (
                      <p>
                        {r.source.subject} ·{" "}
                        {r.source.receivedAt && date(r.source.receivedAt)} ·{" "}
                        {r.source.archiveStatus === "archived"
                          ? "Gearchiveerd"
                          : "Archivering controleren"}
                      </p>
                    ) : (
                      r.evidenceKey
                    )}
                    <ul>
                      {r.history.map((h) => (
                        <li key={h.id}>
                          {date(h.createdAt)} · {h.previousStatus} →{" "}
                          {h.nextStatus} · {h.explanation}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
              {stored ? (
                <div className="flex flex-wrap gap-3">
                  {onOpen ? (
                    <button
                      type="button"
                      className="font-semibold text-primary"
                      onClick={() => onOpen(r.id)}
                    >
                      Bekijken
                    </button>
                  ) : (
                    <Link className="text-primary" href={"/taken?taak=" + r.id}>
                      Bekijken
                    </Link>
                  )}
                  <button
                    type="button"
                    className="font-semibold text-primary"
                    onClick={() => {
                      const prior = r.history.find((h) =>
                        ["bezig", "open", "wacht_op_klant"].includes(
                          h.previousStatus,
                        ),
                      )?.previousStatus;
                      void change(
                        r,
                        prior === "bezig" || prior === "wacht_op_klant"
                          ? prior
                          : "open",
                      );
                    }}
                  >
                    Terugzetten
                  </button>
                  {group === "lists" && (
                    <button
                      type="button"
                      className="text-gray-600 underline"
                      onClick={() => change(r, "gearchiveerd")}
                    >
                      Archiveren
                    </button>
                  )}
                  {group === "lists" && (
                    <button
                      type="button"
                      className="rounded border bg-white px-2 py-1"
                      onClick={() => change(r, "afgerond")}
                    >
                      Afronden
                    </button>
                  )}
                </div>
              ) : r.status === "afgerond" ? (
                <button
                  className="font-semibold text-primary"
                  onClick={() =>
                    change(r, r.history[0]?.previousStatus || "open")
                  }
                >
                  Heropenen
                </button>
              ) : (
                <Link
                  className="font-semibold text-primary"
                  href={"/taken?taak=" + r.id}
                >
                  Taak bekijken
                </Link>
              )}
              {group === "review" && (
                <button
                  className="rounded bg-primary px-3 py-2 text-white"
                  onClick={() => change(r, "afgerond")}
                >
                  Afronding bevestigen
                </button>
              )}
            </article>
          ))}
          {data.counts[group] > 15 && (
            <div className="flex justify-between py-3">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Vorige
              </button>
              <span>
                {page} / {Math.ceil(data.counts[group] / 15)}
              </span>
              <button
                disabled={page * 15 >= data.counts[group]}
                onClick={() => setPage((p) => p + 1)}
              >
                Volgende
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
