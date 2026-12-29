"use client";
import { useState, useEffect, useCallback } from "react";
type Item = {
  id: string;
  contactId: number;
  title: string;
  reason: string;
  body: string;
  state: string;
  follow?: boolean;
  check?: boolean;
  version: number;
  projectId: string | null;
  destination: {
    channel: "E-mail" | "WhatsApp";
    recipient: string;
    subject: string;
  } | null;
};
type Data = {
  items: Item[];
  waiting?: { id: string; name: string; next: string; from: string }[];
  history?: { id: string; title: string; updatedAt: string }[];
  run: null | { at: string; created: number; errors: number };
};
const endpoint = "/api/opvolging/move";
const button =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
function Review({
  item,
  refresh,
  report,
}: {
  item: Item;
  refresh: () => Promise<void>;
  report: (text: string) => void;
}) {
  const [body, setBody] = useState(item.body),
    [checked, setChecked] = useState(false),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [error, setError] = useState("");
  const changed = body !== item.body,
    approved = item.state === "akkoord",
    stale = item.state === "herzien";
  const to = item.destination;
  const manual = item.title.endsWith(" · Bellen");
  const waiting = item.state === "verzenden" || item.state === "onzeker";
  async function act(cmd: string) {
    if (busy || locked || waiting) return;
    if (cmd === "versturen" && (!to || !checked)) return;
    report("");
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
          ...(cmd === "versturen" ? to : {}),
          cmd,
          body,
          checked,
          id: item.id,
          version: item.version,
        }),
      });
      if (!response.ok) {
        if (cmd === "versturen") setLocked(true);
        setError(
          response.status === 409
            ? "De bron, versie of contacttijd vraagt controle. Vernieuw de lijst en beoordeel het voorstel opnieuw."
            : "Controleer de actuele status in Kantoor.",
        );
        return;
      }
      if (cmd === "versturen") {
        setLocked(true);
        const result = await response.json();
        report(
          result.status === "verzonden"
            ? (to?.channel === "WhatsApp" ? "WhatsApp" : "Mautic") +
                " heeft de verzending bevestigd. " +
                item.title
            : "Verzending niet bevestigd. Controleer het kanaal en verstuur niet opnieuw.",
        );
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
      if (cmd === "versturen") setLocked(true);
      setError(
        "Geen bevestiging ontvangen. Vernieuw de lijst voor je verdergaat.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">
        {item.follow
          ? (item.state === "eindcontrole"
              ? "Eindcontrole"
              : item.state === "dossiercheck"
                ? "Dossier controleren"
                : "Tweede kanaal") +
            " · " +
            item.title.split(" · ")[1]
          : item.title}
      </h3>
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
      {item.check && (
        <p className="text-sm">
          Na bevestigde verzending volgt na 14 dagen zonder reactie een controle
          voor één andere contactpoging. Controleer ook de correspondentie in
          Realworks.
        </p>
      )}
      {item.follow ? (
        <fieldset disabled={busy || locked} className="space-y-3">
          {item.state === "kanaalcheck" && (
            <p>Gespreksvoorstel · {item.body}</p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            Ik heb de actuele zoekopdracht, Realworks-correspondentie,
            contactafspraken en laatste reactie gecontroleerd.
          </label>
          <div className="flex flex-wrap gap-2">
            {item.state === "kanaalcheck" && (
              <>
                <button
                  disabled={!checked}
                  className={button}
                  onClick={() => act("gebeld_geen_gehoor")}
                >
                  Gebeld en geen gehoor
                </button>
                <button
                  disabled={!checked}
                  className={button}
                  onClick={() => act("whatsapp_handmatig")}
                >
                  Zelf via WhatsApp verstuurd
                </button>
              </>
            )}
            {item.state === "eindcontrole" && (
              <button
                disabled={!checked}
                className={button}
                onClick={() => act("gestopt_in_realworks")}
              >
                Al beëindigd in Realworks
              </button>
            )}
            <button
              disabled={!checked}
              className={button}
              onClick={() => act("stopronde")}
            >
              Ronde sluiten zonder vervolg
            </button>
          </div>
          <p className="text-sm">
            Deze knoppen registreren alleen de uitkomst. Na een tweede poging
            volgt na 30 dagen zonder antwoord een eindcontrole.
          </p>
        </fieldset>
      ) : waiting ? (
        <p role="status" className="rounded-lg bg-amber-50 p-3">
          {item.state === "onzeker"
            ? "De verzending is onzeker."
            : "De verzending wordt verwerkt."}{" "}
          Controleer het gesprek of Mautic voordat je verdergaat. Er volgt geen
          automatische tweede poging.
        </p>
      ) : (
        <fieldset disabled={busy || locked} className="space-y-3">
          {to && (
            <div className="break-words rounded-lg bg-slate-50 p-3 text-sm">
              <p>
                Via{" "}
                {to.channel === "E-mail" ? "Mautic" : "WhatsApp van kantoor"}{" "}
                naar <strong>{to.recipient}</strong>
              </p>
              {to.channel === "E-mail" && (
                <>
                  <p>Onderwerp · {to.subject}</p>
                  <p>Realworks Standaard · bcc info@devreemakelaardij.nl</p>
                </>
              )}
            </div>
          )}
          {!to && !manual && !approved && !stale && (
            <p>
              De ontvanger of bron kon niet worden bevestigd. Beoordeel dit
              voorstel opnieuw.
            </p>
          )}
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
              {!approved && (to || (manual && !changed)) && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                    className="mt-1"
                  />
                  Ik heb de ontvanger, de contactafspraak, het laatste contact
                  en eventueel aanbod gecontroleerd.
                </label>
              )}
              {approved && !changed && (
                <p className="text-sm font-semibold">
                  Goedgekeurd voor handmatige opvolging. Er is niets verstuurd.
                </p>
              )}
            </>
          )}
          {to && (
            <button
              type="button"
              className="w-full rounded-lg bg-emerald-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              disabled={!checked || !body.trim()}
              onClick={() => act("versturen")}
            >
              {busy
                ? "Bezig…"
                : "Goedkeuren en versturen via " +
                  (to.channel === "E-mail" ? "Mautic" : "WhatsApp")}
            </button>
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
                  (approved || manual) &&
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
      )}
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
    [notice, report] = useState(""),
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
        Dagelijkse controle vanaf 08.00 uur. Je kunt de tekst aanpassen.
        Goedkeuren en versturen verzendt de getoonde tekst direct. Beladviezen
        handel je zelf af.
      </p>
      {notice && (
        <p role="status" className="rounded-lg bg-white p-3">
          {notice}
        </p>
      )}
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
              key={JSON.stringify([
                item.id,
                item.version,
                item.destination,
                item.state,
              ])}
              item={item}
              refresh={refresh}
              report={report}
            />
          ))}
          {!!data.waiting?.length && (
            <details className="text-sm">
              <summary>
                In afwachting van reactie · {data.waiting.length}
              </summary>
              {data.waiting.map((t) => (
                <p key={t.id}>
                  {t.name} · {t.next} vanaf{" "}
                  {new Date(t.from).toLocaleString("nl-NL", {
                    timeZone: "Europe/Amsterdam",
                  })}
                </p>
              ))}
            </details>
          )}
          {!!data.history?.length && (
            <details className="text-sm">
              <summary>Verzending bevestigd · afgelopen zeven dagen</summary>
              {data.history.map((h) => (
                <p key={h.id}>
                  {new Date(h.updatedAt).toLocaleString("nl-NL", {
                    timeZone: "Europe/Amsterdam",
                  })}{" "}
                  · {h.title}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
