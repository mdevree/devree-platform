"use client";
import { useState, useEffect, useCallback } from "react";
type Item = {
  id: string;
  contactId: number;
  title: string;
  reason: string;
  body: string;
  state: string;
  version: number;
  projectId: string | null;
};
type Data = {
  items: Item[];
  run: null | { at: string; created: number; errors: number };
};
const endpoint = "/api/opvolging/move";
const button =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
function Review({
  item,
  refresh,
}: {
  item: Item;
  refresh: () => Promise<void>;
}) {
  const [body, setBody] = useState(item.body),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const changed = body !== item.body,
    approved = item.state === "akkoord",
    stale = item.state === "herzien";
  async function act(cmd: string) {
    if (busy) return;
    if (
      cmd === "herzien" &&
      !confirm(
        "Een nieuwe beoordeling vervangt dit concept. De vorige versie blijft in de historie. Doorgaan?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "zoekadvies",
          cmd,
          body,
          checked,
          id: item.id,
          version: item.version,
        }),
      });
      if (!response.ok) {
        setError(
          response.status === 409
            ? "De bron, versie of contacttijd vraagt controle. Vernieuw de lijst en beoordeel het voorstel opnieuw."
            : "Controleer de actuele status in Kantoor.",
        );
        return;
      }
      if (cmd === "kopiëren") {
        const result = await response.json();
        if (result.body !== body) throw Error();
        try {
          await navigator.clipboard.writeText(body);
          alert("Gekopieerd. Er is niets verstuurd.");
        } catch {
          alert(
            "Automatisch kopiëren lukte niet. Selecteer de goedgekeurde tekst en kopieer die zelf.",
          );
        }
      }
      await refresh();
    } catch {
      setError(
        "Geen bevestiging ontvangen. Vernieuw de lijst voor je verdergaat.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">{item.title}</h3>
      <p className="text-sm">{item.reason}</p>
      <div className="flex gap-4 text-sm">
        <a
          className="underline"
          href={
            "https://connect.devreemakelaardij.nl/s/contacts/view/" +
            item.contactId
          }
          target="_blank"
          rel="noreferrer"
        >
          Relatie bekijken
        </a>
        {item.projectId && (
          <a className="underline" href={"/projecten/" + item.projectId}>
            Verkoopdossier
          </a>
        )}
        <span>Versie {item.version}</span>
      </div>
      <fieldset disabled={busy} className="space-y-3">
        {stale ? (
          <p role="status">
            Dossier gewijzigd. Controleer de aanleiding opnieuw.
          </p>
        ) : (
          <>
            <textarea
              className="block w-full rounded-lg border p-3"
              aria-label="Persoonlijk concept"
              rows={7}
              maxLength={1800}
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setChecked(false);
              }}
            />
            {!approved && !changed && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                  className="mt-1"
                />
                Ik heb de ontvanger, de contactafspraak, het laatste contact en
                eventueel aanbod gecontroleerd.
              </label>
            )}
            {approved && !changed && (
              <p className="text-sm font-semibold">
                Goedgekeurd voor handmatige opvolging. Er is niets verstuurd.
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {changed ? (
            <button
              className={button}
              disabled={!body.trim()}
              onClick={() => act("bewaren")}
            >
              Nieuwe versie bewaren
            </button>
          ) : (
            <>
              {!stale &&
                (approved ? (
                  <button className={button} onClick={() => act("kopiëren")}>
                    Controleren en kopiëren
                  </button>
                ) : (
                  <button
                    className={button}
                    disabled={!checked}
                    onClick={() => act("akkoord")}
                  >
                    Akkoord voor handmatig gebruik
                  </button>
                ))}
              <button className={button} onClick={() => act("herzien")}>
                Opnieuw beoordelen
              </button>
              <button className={button} onClick={() => act("overslaan")}>
                Overslaan
              </button>
              <button className={button} onClick={() => act("afgerond")}>
                Al afgehandeld
              </button>
            </>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </article>
  );
}
export function SearchReviews() {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(endpoint + "?zoekadvies=1", {
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      setData(await response.json());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return (
    <section
      id="zoekadvies"
      className="scroll-mt-24 space-y-3 rounded-xl bg-slate-100 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Persoonlijke zoekadviezen {data && "· " + data.items.length}
        </h2>
        <button className={button} onClick={() => void refresh()}>
          Lijst vernieuwen
        </button>
      </div>
      <p className="text-sm">
        Dagelijkse controle vanaf 08.00 uur. Na akkoord neem je zelf contact op
        via het passende kanaal. Markeer het voorstel daarna als afgehandeld.
      </p>
      {error ? (
        <p role="alert">Zoekadviezen niet beschikbaar.</p>
      ) : !data ? (
        <p>Laden…</p>
      ) : (
        <>
          {data.run ? (
            <p className="text-sm">
              Laatste controle op{" "}
              {new Date(data.run.at).toLocaleString("nl-NL", {
                timeZone: "Europe/Amsterdam",
              })}{" "}
              · {data.run.created} nieuw · {data.run.errors} fouten
            </p>
          ) : (
            <p>De eerste controle staat nog open.</p>
          )}
          {data.items.map((item) => (
            <Review
              key={item.id + "-" + item.version}
              item={item}
              refresh={refresh}
            />
          ))}
        </>
      )}
    </section>
  );
}
