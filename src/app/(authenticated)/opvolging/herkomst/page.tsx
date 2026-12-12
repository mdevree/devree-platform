import Link from "next/link";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { origins } from "@/lib/office/origins";
import { midnight } from "@/lib/office/time";
import Herkomst from "@/components/projects/Herkomst";
import { prisma } from "@/lib/prisma";
export const dynamic = "force-dynamic";
function eur(n: number) {
  return Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
  }).format(n / 100);
}
function date(t: string) {
  return new Date(t).toLocaleDateString("nl-NL", {
    timeZone: "Europe/Amsterdam",
  });
}
export default async function Sources({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; dagen?: string; filter?: string }>;
}) {
  const user = await whatsappMobileActor();
  if (!user) return <p>Log opnieuw in.</p>;
  const params = await searchParams,
    n = [30, 120, 365].includes(Number(params.dagen))
      ? Number(params.dagen)
      : 120;
  const now = new Date(),
    from = midnight(now, 1 - n),
    to = midnight(now, 1);
  const items = await origins(from, to, params.project);
  const shows = items.filter((x) =>
    params.filter === "eerder"
      ? !!x.prior
      : params.filter === "onbekend"
        ? x.origin.channel === "Onbekend"
        : true,
  );
  const stats = await prisma.adsTouchpoint.groupBy({
    by: ["eventType"],
    where: { occurredAt: { gte: from, lt: to } },
    _count: { _all: true },
  });
  return (
    <section className="mx-auto max-w-5xl space-y-4">
      <Link className="text-sm text-primary underline" href="/projecten">
        Projecten
      </Link>
      <h1 className="text-2xl font-semibold">Herkomst van verkoopprojecten</h1>
      <p className="text-sm text-gray-600">
        Per project op aanmaakdatum, inclusief leads en geannuleerde projecten.
        Een import kan later zijn dan de aanvraag. Een eerdere afspraak of
        telefoontje bewijst de herkomst niet.
      </p>
      <nav className="flex flex-wrap gap-3 text-primary">
        {[30, 120, 365].map((d) => (
          <Link
            className={d === n && !params.project ? "font-bold" : "underline"}
            key={d}
            href={"/opvolging/herkomst?dagen=" + d}
          >
            {d} dagen
          </Link>
        ))}
      </nav>
      <div className="overflow-auto rounded-lg border bg-white p-3">
        <table className="w-full text-right text-sm">
          <thead>
            <tr>
              {[
                "Aanvraag via",
                "Projecten",
                "Eerdere afspraak",
                "Verkoopgesprek gepland in verleden",
                "Ondertekend",
                "Facturen excl. btw",
                "Betaald excl. btw",
              ].map((h) => (
                <th key={h} className="p-2 first:text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...new Set(items.map((x) => x.origin.channel))].map((k) => {
              const group = items.filter((x) => x.origin.channel === k);
              const count = group.reduce((a, g) => a + g.invoices.count, 0);
              return (
                <tr className="border-t" key={k}>
                  <td className="p-2 text-left">{k}</td>
                  <td>{group.length}</td>
                  <td>{group.filter((g) => g.prior).length}</td>
                  <td>{group.filter((g) => g.conversation).length}</td>
                  <td>{group.filter((g) => g.signed).length}</td>
                  <td>
                    {count
                      ? eur(group.reduce((a, g) => a + g.invoices.invoiced, 0))
                      : "—"}
                  </td>
                  <td>
                    {count
                      ? eur(group.reduce((a, g) => a + g.invoices.paid, 0))
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs">
          Alleen gekoppelde facturen met controleerbare status. Betaald vereist
          ook een betaaldatum. Buiten telling{" "}
          {items.reduce((a, p) => a + p.invoices.excluded, 0)} factuurregels.
          Ondertekend vereist bevestiging voor het gekoppelde document. Agenda
          toont geen bewijs van aanwezigheid.
        </p>
      </div>
      {!params.project && (
        <>
          <details className="text-sm">
            <summary className="cursor-pointer">
              Websitecontrole · {n} dagen
            </summary>
            {[
              "planner_opened",
              "calendly_widget_loaded",
              "calendly_scheduled",
              "phone_click",
              "whatsapp_click",
              "email_click",
            ].map((k) => (
              <p key={k}>
                {k} ·{" "}
                {stats.find((x) => x.eventType === k)?._count._all ??
                  "geen registratie"}
              </p>
            ))}
            <p>
              De website registreert hier alleen met een positief
              toestemmingssignaal. Registraties zijn geen opdrachten.
              Tijdsoverlap bij een telefoonklik blijft onbevestigd.
            </p>
          </details>
          <div className="flex flex-wrap gap-3 text-sm text-primary">
            {[
              ["", "Alles"],
              ["eerder", "Eerdere bezichtigingsafspraak"],
              ["onbekend", "Bron onbekend"],
            ].map(([key, v]) => (
              <Link
                className={
                  key === (params.filter || "") ? "font-bold" : "underline"
                }
                key={v}
                href={"/opvolging/herkomst?dagen=" + n + "&filter=" + key}
              >
                {v}
              </Link>
            ))}
          </div>
        </>
      )}
      <p>
        {shows.length} van {items.length} projecten
      </p>
      {shows.map((p) => (
        <article key={p.id} className="rounded-xl border bg-white p-4">
          <Link
            className="font-semibold text-primary underline"
            href={"/projecten/" + p.id}
          >
            {p.name}
          </Link>{" "}
          · {date(p.created)} · {p.cancelled ? "Geannuleerd" : p.stage}
          <p className="text-sm">
            {p.ownerCount} gekoppelde opdrachtgever(s) ·{" "}
            {p.prior ? (
              <Link
                className="underline"
                href={"/agenda?afspraak=" + p.prior.id}
              >
                Eerdere bezichtigingsafspraak {date(p.prior.date)}
              </Link>
            ) : (
              "Geen eerdere bezichtigingsafspraak vastgesteld"
            )}
            {p.call ? " · Inkomend gesprek " + date(p.call) : ""}
          </p>
          <p className="text-sm">
            Aanvraag via <strong>{p.origin.channel}</strong> · Reden{" "}
            {p.origin.reason || "onbekend"}{" "}
            {p.origin.evidence && " · " + p.origin.evidence}
          </p>
          <Herkomst
            key={p.version}
            origin={p.origin}
            projectId={p.id}
            version={p.version}
          />
        </article>
      ))}
    </section>
  );
}
