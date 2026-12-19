import type { ZoekRegel } from "@/lib/zoekersBalie";
import { OpenKans } from "./ZoekersOverzicht";
import Link from "next/link";
import { leesConcepten, leesKansen, type Werkregel } from "@/lib/zoekerWerk";
const tijd = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Amsterdam",
});
export function Werkvak({
  items,
  concept,
  regels,
}: {
  items: Werkregel[] | null;
  concept: boolean;
  regels?: ZoekRegel[];
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 p-4">
        <h2 className="flex items-center justify-between gap-3 text-lg font-semibold text-slate-900">
          {concept ? "Concepten beoordelen" : "Extra kansen onderzoeken"}
          {items && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm tabular-nums">
              {items.length}
            </span>
          )}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {concept
            ? "Kantoorbreed, volgens je toegangsrechten. Open het concept voor controle."
            : "Maximaal vijf mogelijke matches. Open eerst het zoekprofiel. Controleer beschikbaarheid, e-mail en eerder contact vóór opvolging."}
        </p>
      </div>
      {!items ? (
        <p className="p-4 text-amber-900" role="alert">
          Laden mislukt. Vernieuw de pagina.
        </p>
      ) : items.length === 0 ? (
        <p className="p-4 text-sm text-slate-600">
          {concept
            ? "Geen open concepten voor jou in deze selectie."
            : "Geen aanvullende matches door de controles gekomen."}
        </p>
      ) : (
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {items.map((r, i) => (
            <li className="p-4 text-sm" key={r.href + i}>
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <span
                  className={
                    r.check
                      ? "font-medium text-amber-800"
                      : concept
                        ? "font-medium text-indigo-800"
                        : "font-medium text-teal-800"
                  }
                >
                  {r.soort}
                </span>
                <time
                  dateTime={r.tijd.toISOString()}
                  className="text-xs text-slate-500"
                >
                  {tijd.format(r.tijd)}
                </time>
              </div>
              <p className="my-1 break-words font-semibold text-slate-900">
                {r.wie}
              </p>
              <p className="break-words text-slate-600">{r.reden}</p>
              {!concept ? (
                <OpenKans
                  regel={regels?.find((x) => x.id === r.opdracht)}
                  href={r.href}
                />
              ) : (
                <Link
                  prefetch={false}
                  href={r.href}
                  className="mt-2 inline-flex min-h-9 items-center rounded-md border border-slate-200 px-3 font-medium text-slate-800 hover:bg-slate-50"
                >
                  {concept
                    ? r.check
                      ? "Controle openen"
                      : "Concept bekijken"
                    : "Woningkans bekijken"}{" "}
                  <span className="ml-2" aria-hidden>
                    →
                  </span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
export default async function ZoekerWerk({
  email,
  regels,
}: {
  email: string;
  regels: ZoekRegel[];
}) {
  const [drafts, leads] = await Promise.all([
    leesConcepten(
      email,
      process.env.WHATSAPP_REPLY_OFFICE_ENABLED === "1",
    ).catch(() => null),
    leesKansen().catch(() => null),
  ]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">
            Zoekers en opvolging
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Deze pagina verstuurt geen berichten. Je beoordeelt zelf wat er
            nodig is.
          </p>
        </div>
        <a
          href="#zoekers-opzoeken"
          className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
        >
          Zoeker opzoeken ↓
        </a>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Werkvak concept items={drafts} />
        <Werkvak
          concept={false}
          items={
            leads?.filter((item) =>
              regels.some((x) => x.id === item.opdracht && !x.controles.length),
            ) ?? null
          }
          regels={regels}
        />
      </div>
    </div>
  );
}
