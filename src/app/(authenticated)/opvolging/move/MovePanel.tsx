"use client";
import { moveTab, type Tab } from "@/lib/office/hub";
import { channels, periods, outcomes } from "@/lib/office/channel";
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
type Run = {
  at: string;
  enabled: boolean;
  created: number;
  skipped: number;
  errors: number;
  reasons: Record<string, number>;
  modelAssessments?: number;
  reused?: number;
};
const reasonLabels: Record<string, string> = {
  andere_opvolging_actief: "Andere opvolging of wachttijd",
  afspraak_met_eigen_vervolg: "Eigen vervolgactie",
  contactidentiteit_beoordelen: "Identiteit controleren",
  contacthistorie_beoordelen: "Contacthistorie controleren",
  recent_whatsapp_contact: "Recent WhatsApp-contact",
  recent_telefonisch_contact: "Recent telefonisch contact",
  recent_email_contact: "Recent e-mailcontact",
  geen_concrete_aanleiding: "Geen concrete aanleiding",
  geannuleerd: "Geannuleerd",
  vervolgafspraak: "Vervolgafspraak",
  bedenktijd: "Bedenktijd",
  al_concept_voor_afspraak: "Al een concept",
  recent_concept_zelfde_contact: "Recent concept bij deze klant",
  ai_belafspraak_actief: "Belafspraak actief",
  realworks_relatie_zonder_mautic_koppeling: "Mautic-koppeling ontbreekt",
};
type Item = {
  buyerCheck?: string;
  channelAdvice: string | null;
  adviceReason: string | null;
  preferredChannel: string | null;
  preferredWindow: string | null;
  outcome: string | null;
  viewingDraftId: string | null;
  meeting?: { agbegin: string; project: { woningAdres: string } | null } | null;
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
  const [channel, setChannel] = useState(c.preferredChannel || ""),
    [period, setPeriod] = useState(c.preferredWindow || ""),
    [used, setUsed] = useState(""),
    [outcome, setOutcome] = useState(c.outcome || "");
  const latest = c.changes.find(
    (ch) =>
      ["ontvangen", "overslaan", "WhatsApp overgeslagen"].includes(ch.action) ||
      ch.action.includes("verzonden") ||
      ch.action.startsWith("Handmatig "),
  );
  const measurable =
    latest &&
    (latest.action.includes("verzonden") ||
      latest.action.startsWith("Handmatig ")) &&
    ["gesloten", "wachten", "verzonden"].includes(c.state) &&
    !c.viewingDraftId;
  const wa = !!c.viewingDraftId;
  const control = c.state === "controle",
    open = ["wachten", "schrijven", "controle", "nakijken"].includes(c.state);
  const dirty =
    body !== (c.body || "") || (!wa && subject !== (c.subject || ""));
  async function act(action: string) {
    if (busy) return;
    if (
      action === "purchase" &&
      !confirm(
        "Weet je zeker dat deze relatie bij ons heeft gekocht? Deze zoekronde en een eventueel gekoppeld concept worden afgesloten. Dossiertaken en Realworks blijven staan.",
      )
    )
      return;
    if (
      action === "resumeSearch" &&
      !confirm(
        "Heeft de klant bevestigd opnieuw te zoeken of is de koop niet doorgegaan? Nieuwe signalen kunnen weer worden beoordeeld. Dit verstuurt niets.",
      )
    )
      return;
    if (
      action === "manual" &&
      !confirm(
        "Zijn de open bezichtigingen en Move-aanvragen in deze ronde afgehandeld? Het concept vervalt. Er wordt niets verstuurd.",
      )
    )
      return;
    if (
      action === "send" &&
      !confirm(
        "Heb je de serviceafspraak en de ontvanger gecontroleerd en wil je deze versie nu via " +
          (wa ? "WhatsApp" : "Mautic") +
          " versturen aan " +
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
          channel: action === "manual" ? used : channel,
          period,
          outcome,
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
          {wa
            ? "Eigen bezichtiging · WhatsApp"
            : c.state === "verzonden" || c.state === "gesloten"
              ? "Opvolging"
              : "Move · E-mail"}{" "}
          · {c.state} · v{c.version}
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
      {c.buyerCheck && (
        <p className="my-3 text-sm font-medium">{c.buyerCheck}</p>
      )}
      {c.contactId && c.outcome !== "Afmelding" && open && (
        <button
          className={btn}
          disabled={busy || dirty || !!feedback}
          onClick={() => act("purchase")}
        >
          Gekocht via ons · zoekronde sluiten
        </button>
      )}
      {c.buyerCheck &&
        !wa &&
        c.outcome !== "Afmelding" &&
        ["gesloten", "verzonden", "nakijken"].includes(c.state) && (
          <button
            className={btn}
            disabled={busy || dirty || !!feedback}
            onClick={() => act("resumeSearch")}
          >
            Zoektocht hervat
          </button>
        )}
      {wa && (
        <section className="mt-4">
          <h2 className="text-lg font-semibold">
            {c.meeting?.project?.woningAdres || "Eigen bezichtiging"}
          </h2>
          {c.meeting?.agbegin && <p>{date(c.meeting.agbegin)}</p>}
          <p className="text-sm text-slate-600">
            Hetzelfde concept staat bij{" "}
            <Link className="underline" href="/mobile/whatsapp-concepten">
              WhatsApp
            </Link>
            . Een wijziging werkt op beide plekken door.
          </p>
        </section>
      )}
      {wa && c.events.length > 0 && (
        <h3 className="mt-4 font-medium">Move-aanvragen bij deze klant</h3>
      )}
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
      {c.channelAdvice && (
        <p className="my-3 rounded-lg bg-slate-50 p-3 text-sm">
          <strong>Advies · {c.channelAdvice}</strong>
          <br />
          {c.adviceReason}
        </p>
      )}
      {(c.preferredChannel || c.preferredWindow) && (
        <p className="text-sm">
          Bevestigde voorkeur ·{" "}
          {[c.preferredChannel, c.preferredWindow].filter(Boolean).join(" · ")}
        </p>
      )}
      {c.outcome && <p className="text-sm">Laatste uitkomst · {c.outcome}</p>}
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
            {!wa && (
              <input
                aria-label="Onderwerp"
                className={field}
                value={subject}
                maxLength={120}
                onChange={(e) => setSubject(e.target.value)}
              />
            )}
            <textarea
              aria-label="Bericht"
              className={field}
              value={body}
              rows={10}
              maxLength={wa ? 10000 : 2200}
              onChange={(e) => setBody(e.target.value)}
            />
            {dirty ? (
              <button className={btn} onClick={() => act("edit")}>
                Bewaar als nieuwe versie
              </button>
            ) : (
              <button
                className="rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-40"
                disabled={
                  !!c.buyerCheck || !!feedback || !c.recipient?.clientEmail
                }
                onClick={() => act("send")}
              >
                {wa ? "Akkoord en appen" : "Akkoord en mailen"}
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
            {wa ? "WhatsApp overslaan" : "Deze ronde overslaan"}
          </button>
        )}
        {open && c.contactId && (
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer">
              Klantvoorkeur vastleggen
            </summary>
            <p className="my-2">
              Alleen invullen als de klant dit zelf heeft aangegeven. De keuze
              geldt voor deze opvolging. Een bestaand akkoord vervalt.
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                className={btn}
                aria-label="Voorkeurskanaal"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">Geen kanaal aangegeven</option>
                {channels.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <select
                className={btn}
                aria-label="Voorkeurstijd"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                <option value="">Geen dagdeel aangegeven</option>
                {periods.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <button
                className={btn}
                disabled={
                  dirty ||
                  !!feedback ||
                  (channel === (c.preferredChannel || "") &&
                    period === (c.preferredWindow || ""))
                }
                onClick={() => act("preference")}
              >
                Voorkeur bewaren
              </button>
            </div>
          </details>
        )}
        {c.contactId && (open || measurable) && (
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer">
              {measurable ? "Resultaat vastleggen" : "Persoonlijk afgehandeld"}
            </summary>
            <p className="my-2">
              {measurable
                ? "Leg alleen de uitkomst van het laatste contact vast."
                : "Vul dit in na het contact. Hiermee sluit je de hele ronde af zonder een bericht te versturen."}
            </p>
            <div className="flex flex-wrap gap-2">
              {!measurable && (
                <select
                  className={btn}
                  aria-label="Gebruikt kanaal"
                  value={used}
                  onChange={(e) => setUsed(e.target.value)}
                >
                  <option value="">Gebruikt kanaal</option>
                  {channels.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              )}
              <select
                className={btn}
                aria-label="Resultaat"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
              >
                <option value="">Kies een resultaat</option>
                {outcomes.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <button
                className={btn}
                disabled={!outcome || (!measurable && !used)}
                onClick={() => act(measurable ? "outcome" : "manual")}
              >
                Resultaat bewaren
              </button>
            </div>
            <p className="mt-2">
              Verwerk een afmelding ook in de oorspronkelijke
              contactregistratie.
            </p>
          </details>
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
export default function MovePanel({
  tab,
  focus,
}: {
  tab: Tab;
  focus?: string;
}) {
  const [stats, setStats] = useState<{
    recent: number;
    groups: {
      name: string;
      total: number;
      known: number;
      appointments: number;
      helped: number;
      adviceMatched: number;
    }[];
  } | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [items, setItems] = useState<Item[] | null>(null),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(
        url +
          "?overzicht=1" +
          (focus
            ? "&move=" + encodeURIComponent(focus)
            : "&lijst=" + tab + "&pagina=" + page),
        { cache: "no-store" },
      );
      if (!res.ok) throw Error();
      const result = await res.json();
      setMore(!!result.more);
      setItems(
        result.items.filter((c: Item) =>
          focus ? c.id === focus : moveTab(c.state) === tab,
        ),
      );
      setRun(result.run);
      setStats(result.stats);
      setError("");
    } catch {
      setError(
        "De gegevens zijn niet beschikbaar. Controleer of je bent ingelogd als beoordelaar.",
      );
    }
  }, [tab, focus, page]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (items && location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [items]);
  return (
    <section
      id="bezichtigingen"
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Bezichtigingen en Move{items && " · " + items.length}
        </h2>
        <button className={btn} onClick={() => void refresh()}>
          Vernieuwen
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : items === null ? (
        <p>Laden…</p>
      ) : items.length ? (
        items.map((c) => (
          <Case key={c.id + c.version} c={c} refresh={refresh} />
        ))
      ) : (
        <p className="text-sm text-slate-600">
          {focus
            ? "Dit dossier is niet meer afzonderlijk beschikbaar. Bekijk de actuele lijst."
            : "Geen aanvragen in deze selectie."}
        </p>
      )}
      {(more || page > 1) && !focus && (
        <nav
          aria-label="Move-archief"
          className="flex items-center justify-between"
        >
          <button
            className={btn}
            disabled={page === 1 || !items}
            onClick={() => {
              setItems(null);
              setPage(page - 1);
            }}
          >
            Vorige
          </button>
          <span>Pagina {page}</span>
          <button
            className={btn}
            disabled={!more || !items}
            onClick={() => {
              setItems(null);
              setPage(page + 1);
            }}
          >
            Volgende
          </button>
        </nav>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">
          Resultaten, achtergrondcontrole en andere concepten
        </summary>
        <div className="mt-3 space-y-3">
          {run && (
            <details className="rounded-xl border bg-white p-4 text-sm">
              <summary className="cursor-pointer font-medium">
                Eigen bezichtigingen · {date(run.at)} ·{" "}
                {run.enabled
                  ? run.created + " nieuwe concepten"
                  : "uitgeschakeld"}
              </summary>
              <p className="mt-3">
                {run.skipped} overgeslagen · {run.errors} fouten
              </p>
              {run.modelAssessments !== undefined && (
                <p>
                  {run.modelAssessments} AI-beoordelingen · {run.reused}{" "}
                  ongewijzigd of al in behandeling
                </p>
              )}
              <ul className="mt-2">
                {Object.entries(run.reasons).map(([reason, n]) => (
                  <li key={reason}>
                    {n} × {reasonLabels[reason] || reason.replaceAll("_", " ")}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details className="rounded-xl border bg-white p-4 text-sm">
            <summary className="cursor-pointer font-medium">
              Kanaal en resultaat · afgelopen 90 dagen
            </summary>
            {!stats ? (
              <p>Overzicht tijdelijk niet beschikbaar.</p>
            ) : (
              <>
                <p className="my-3">
                  We vergelijken alleen contacten die minstens zeven dagen
                  geleden zijn vastgelegd. {stats.recent} contacten vallen nog
                  binnen die termijn. Alleen resultaten die binnen zeven dagen
                  zijn geregistreerd tellen mee. Een ontbrekende uitkomst blijft
                  onbekend.
                </p>
                {stats.groups.length ? (
                  <ul className="space-y-3">
                    {stats.groups.map((g) => (
                      <li key={g.name}>
                        <b>{g.name}</b> · {g.total} contacten ·{" "}
                        {g.adviceMatched} volgens advies
                        <br />
                        {g.known} uitkomsten bekend · {g.appointments} afspraken
                        · {g.helped} geholpen
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Nog geen afgeronde meetperiode.</p>
                )}
              </>
            )}
          </details>
          <nav className="flex flex-wrap gap-3 text-sm">
            <Link className="underline" href="/mobile/whatsapp-concepten">
              WhatsApp-concepten
            </Link>
            <Link className="underline" href="/digitale-medewerker">
              Alle bestaande concepten
            </Link>
          </nav>
        </div>
      </details>
    </section>
  );
}
