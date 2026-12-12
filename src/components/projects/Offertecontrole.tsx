"use client";

import type { ExpectedSales } from "@/lib/expectedSales";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowPathIcon, ChevronDownIcon } from "@heroicons/react/24/outline";
import type { ProposalWatch, ProposalWatchItem } from "@/lib/proposalWatch";

const labels = {
  signal: "Mogelijk andere makelaar",
  review: "Handmatig controleren",
  own: "Eigen aanbod",
  none: "Geen marktsignaal",
};

const mailLabels = {
  other_broker: "Mogelijke keuze voor andere makelaar per e-mail. Lees het antwoord in de mailbox.",
  verify_sender:
    "Afwijkende afzender. Adres en offertelink komen overeen. Controleer identiteit en e-mail vóór beoordeling.",
};

function date(value: string | null, withTime = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return "onbekend";
  return new Date(value).toLocaleString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function needsReview(item: ProposalWatchItem) {
  return item.state === "signal" || item.state === "review" || !!item.mailSignal || item.blockers.length > 0;
}

function Offer({ item }: { item: ProposalWatchItem }) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:justify-between">
      <div className="min-w-0 space-y-1.5 wrap-anywhere">
        <h3 className="font-semibold text-gray-900">{item.address || "Adres onbekend"}</h3>
        <p className="text-xs text-gray-600">
          Offerte aangemaakt op {date(item.createdAt)}
          {item.expiresAt && (
            <>
              {" "}
              ·{" "}
              <span className={item.expired ? "font-semibold text-amber-900" : ""}>
                {item.expired ? "Link verlopen op" : "Link geldig tot"} {date(item.expiresAt, true)}
              </span>
            </>
          )}
        </p>
        {item.mailSignal && (
          <p
            className={`rounded-md px-3 py-2 ${
              item.mailSignal.kind === "verify_sender"
                ? "bg-amber-50 text-amber-900"
                : "bg-blue-50 text-blue-900"
            }`}
          >
            <strong>{date(item.mailSignal.receivedAt, true)}</strong> · {mailLabels[item.mailSignal.kind]}
          </p>
        )}
        <p>
          <strong>{labels[item.state]}</strong> · {item.reason}
        </p>
        {item.blockers.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-amber-900">
            {item.blockers.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        )}
        {item.evidence.length > 0 && (
          <ul className="space-y-1 border-l-2 border-gray-200 pl-3 text-gray-600">
            {item.evidence.map((entry, i) => (
              <li key={i}>
                {entry.label} · {entry.kind || "Type onbekend"} · {entry.broker || "Makelaar onbekend"}
                <span className="block text-xs">
                  Object {entry.objectId || "onbekend"} · mutatiedatum {date(entry.date)} · bron{" "}
                  {date(entry.sourceAt, true)} · ontvangen {date(entry.receivedAt, true)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Link
        href={"/projecten/" + encodeURIComponent(item.projectId) + "?tab=dossier"}
        prefetch={false}
        aria-label={"Dossier controleren voor " + (item.address || "onbekend adres")}
        className="shrink-0 self-start rounded-lg border border-gray-300 bg-white px-3 py-2 font-medium text-primary hover:bg-gray-50"
      >
        Dossier controleren
      </Link>
    </li>
  );
}

export function Offerteoverzicht({ data }: { data: ProposalWatch }) {
  const attention = data.items.filter(needsReview);
  const rest = data.items.filter((item) => !needsReview(item));
  const mailAge = Date.parse(data.checkedAt) - Date.parse(data.mailCheckedAt ?? "");
  const mailFresh = mailAge >= 0 && mailAge <= 2 * 60 * 60 * 1000;
  return (
    <details className="group min-w-0 flex-1">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-1">
        <ChevronDownIcon aria-hidden className="h-4 w-4 group-open:rotate-180" />
        <span className="font-semibold text-gray-900">Controle verkoopoffertes</span>
        <span className={attention.length ? "font-semibold text-amber-900" : "text-gray-600"}>
          {attention.length} te beoordelen van {data.items.length}
        </span>
        {!data.fresh && <span className="font-medium text-amber-900">Actualiteit mutaties onzeker</span>}
        {!mailFresh && (
          <span className="font-medium text-amber-900">
            E-mailcontrole niet actueel. Controleer de mailbox handmatig.
          </span>
        )}
      </summary>
      <div className="mt-3 border-t border-gray-200 pt-3">
        <p className="text-xs text-gray-600">
          Kantoorbreed, los van de projectfilters · Gecontroleerd op {date(data.checkedAt, true)} · Laatste
          mutatiebericht {date(data.sourceAt, true)} · Mailbox gecontroleerd op{" "}
          {date(data.mailCheckedAt ?? null, true)}
        </p>
        <p className="mt-1 text-xs text-gray-600">
          Alleen herkenbare antwoorden uit de laatste 90 dagen in de kantoormail worden getoond. Controleer de
          afzender en het laatste antwoord, ook als er geen signaal is.
        </p>
        {!data.fresh && (
          <p className="mt-2 text-amber-900">Controleer de mutatiebron. Recent aanbod kan ontbreken.</p>
        )}
        {data.items.length === 0 ? (
          <p className="mt-3">Geen verkoopoffertes binnen de selectie.</p>
        ) : (
          <>
            <p className="mt-3">
              Een advertentie of verlopen link bewijst geen afwijzing. Controleer het adres, de reactie van de
              klant en eventuele ondertekening. Kies alleen bij een bevestigde overstap in het dossier{" "}
              <strong>Project annuleren</strong> met reden <strong>Gekozen voor een andere makelaar</strong>.
              Dit trekt alle open voorstellen in dat project in.
            </p>
            <ul className="divide-y divide-gray-200">
              {[...attention, ...rest].map((item) => (
                <Offer key={item.proposalId} item={item} />
              ))}
            </ul>
          </>
        )}
      </div>
    </details>
  );
}

type Overview = ProposalWatch & { expected?: ExpectedSales | null };

export function VerwachteOpdrachten({ data }: { data: ExpectedSales }) {
  const recent = data.mailCheckedAt && Date.parse(data.checkedAt) - Date.parse(data.mailCheckedAt) <= 7200000;
  if (!data.items.length) return null;
  return (
    <section aria-label="Verwachte verkoopopdrachten" className="mb-5 rounded-xl border border-teal-200 bg-white px-4 py-3 text-sm text-gray-700">
      <h2 className="font-semibold text-teal-900">Verwachte verkoopopdrachten ({data.count})</h2>
      <p className="mt-1 text-xs">Mondeling akkoord – wacht op klant. Geen automatische offerteherinnering. Beoordeel elk signaal voor de verkoop start.</p>
      <ul className="my-2 divide-y divide-gray-100">
        {data.items.map(item => (
          <li key={item.projectId} className="py-2">
            <Link href={"/projecten/" + item.projectId + "?tab=dossier"} className="font-semibold text-primary hover:underline">{item.address}</Link>
            <span className="ml-2 text-xs">Vastgelegd op {date(item.verbalAgreementAt, true)}</span>
            {item.warnings.map(text => <p key={text} className="mt-1 text-amber-900">{text}</p>)}
            {item.signals.length ? (
              <ul className="mt-1 space-y-1">
                {item.signals.map((s, i) => <li key={i} className="rounded bg-amber-50 px-2 py-1 text-amber-950">
                  {date(s.at, s.kind !== "market")} · {s.summary}
                  {s.evidence?.map((row, j) => <p key={j} className="text-xs">{row.label}</p>)}
                </li>)}
              </ul>
            ) : <p className="mt-1">Geen nieuw signaal in de gecontroleerde bronnen.</p>}
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-600">
        <span className={recent ? "" : "text-amber-900"}>{recent ? "E-mail gecontroleerd" : "E-mailcontrole onvolledig of verouderd"} · {date(data.mailCheckedAt ?? null, true)}</span>
        {" · "}<span className={data.fresh ? "" : "text-amber-900"}>{data.fresh ? "Marktgegevens" : "Marktgegevens niet actueel"} · {date(data.sourceAt)}</span>
      </p>
    </section>
  );
}

export default function Offertecontrole() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [unauthorized, setUnauthorized] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setLoading(true);
      setAttempt(n => n + 1);
    };
    window.addEventListener("project-stage-change", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("project-stage-change", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch("/api/projecten/offertecontrole", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          if (!controller.signal.aborted) setUnauthorized(response.status === 401);
          throw new Error();
        }
        const result: Overview = await response.json();
        if (
          typeof result.fresh !== "boolean" ||
          !Number.isFinite(Date.parse(result.checkedAt)) ||
          !Array.isArray(result.items) ||
          !result.items.every(
            (item) =>
              item?.projectId &&
              item.proposalId &&
              Object.hasOwn(labels, item.state) &&
              (!item.mailSignal || Object.hasOwn(mailLabels, item.mailSignal.kind)) &&
              Array.isArray(item.evidence) &&
              item.evidence.every((entry) => typeof entry?.label === "string") &&
              Array.isArray(item.blockers) &&
              item.blockers.every((text) => typeof text === "string"),
          )
        )
          throw new Error();
        if (!controller.signal.aborted) setData(result);
      } catch {
        if (!controller.signal.aborted) setData(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt]);

  return (
    <>
    <section
      aria-label="Controle verkoopoffertes"
      aria-busy={loading}
      className="mb-5 flex flex-wrap items-start gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700"
    >
      {data ? (
        <Offerteoverzicht data={data} />
      ) : (
        <p className="min-w-0 flex-1 py-1" role="status">
          {loading
            ? "Verkoopoffertes controleren…"
            : unauthorized
              ? "Log opnieuw in om de verkoopoffertes te controleren."
              : "Controle verkoopoffertes niet beschikbaar. Probeer het opnieuw."}
        </p>
      )}
      <button
        type="button"
        disabled={loading}
        onClick={() => {
          setLoading(true);
          setUnauthorized(false);
          setAttempt((n) => n + 1);
        }}
        className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-primary hover:bg-gray-50 disabled:opacity-60"
      >
        <ArrowPathIcon className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
        {loading || data ? "Verversen" : "Opnieuw"}
      </button>
    </section>
    {data && (data.expected
      ? <VerwachteOpdrachten data={data.expected} />
      : <p role="status" className="mb-5 text-sm text-amber-900">Verwachte opdrachten konden niet worden gecontroleerd.</p>)}
    </>
  );
}
