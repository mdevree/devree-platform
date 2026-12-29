import SearchEvaluation from "./SearchEvaluation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { reviewEmail } from "@/lib/listingSearch";
import { midnight } from "@/lib/office/time";
import { visiblePurposes } from "@/lib/office/draft";

export const dynamic = "force-dynamic";
export default async function Evaluation({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string; bron?: string }>;
}) {
  const actor = await whatsappMobileActor();
  if (!actor) return <p>Log opnieuw in.</p>;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  const admin =
    user.role === "manager" || user.email.toLowerCase() === reviewEmail;
  const q = await searchParams,
    page = Math.max(1, Math.min(10000, parseInt(q.pagina || "1") || 1));
  const selected = [
    "opvolging",
    "taak",
    "verslag",
    "concept",
    "instelling",
    "herkomst",
    "meting",
  ].includes(q.bron || "")
    ? q.bron
    : undefined;
  const from = midnight(new Date(), -29);
  const [counts, times, rows, names, current] = await Promise.all([
    prisma.officeChange.groupBy({
      by: ["domain", "action"],
      where: { createdAt: { gte: from } },
      _count: { _all: true },
    }),
    prisma.officeChange.findMany({
      where: { domain: "meting", createdAt: { gte: from } },
      select: { changes: true },
    }),
    admin
      ? prisma.officeChange.findMany({
          where: { domain: selected },
          orderBy: { id: "desc" },
          take: 31,
          skip: (page - 1) * 30,
        })
      : [],
    prisma.user.findMany({ select: { id: true, name: true } }),
    prisma.officeReview.groupBy({
      by: ["state"],
      where: { kind: { notIn: ["feedback", "origin"] } },
      _count: { _all: true },
    }),
  ]);
  const visible = await prisma.followUpDraft.findMany({
    where: {
      ...visiblePurposes(actor.email),
      id: {
        in: rows.filter((r) => r.domain === "concept").map((r) => r.recordId),
      },
    },
    select: { id: true },
  });
  const run = (
    await prisma.appSetting.findUnique({ where: { key: "last_office_review" } })
  )?.value as
    | { at: string; checked: number; changed: number; errors: number }
    | undefined;
  const measures = times.map(
    (t) => t.changes as Record<string, { naar?: unknown }>,
  );
  const groups = ["meten", "voorstel"].map((mode) => {
    const rows = measures.filter((r) => r.mode?.naar === mode);
    const durations = rows
      .map((r) => r.seconds?.naar)
      .filter((x): x is number => typeof x === "number")
      .sort((a, b) => a - b);
    const n = durations.length;
    return {
      mode,
      total: rows.length,
      n,
      median: n
        ? Math.round(
            (durations[Math.floor(n / 2)] +
              durations[Math.floor((n - 1) / 2)]) /
              2,
          )
        : null,
      offered: rows.filter((r) => Number(r.suggested?.naar) > 0).length,
      changed: rows.filter(
        (r) => r.edited?.naar === true && Number(r.suggested?.naar) > 0,
      ).length,
    };
  });
  const seconds = times
    .flatMap((t) => {
      const n = (t.changes as { seconds?: { naar?: number } })?.seconds?.naar;
      return typeof n === "number" ? [n] : [];
    })
    .sort((a, b) => a - b);
  const median = seconds.length
    ? Math.round(
        (seconds[Math.floor((seconds.length - 1) / 2)] +
          seconds[Math.floor(seconds.length / 2)]) /
          2,
      )
    : null;
  const url = (p: number) =>
    "/opvolging/evaluatie?bron=" + (selected || "") + "&pagina=" + p;
  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <Link className="text-primary underline" href="/opvolging">
        Terug naar opvolging
      </Link>
      <h1 className="text-2xl font-semibold">Evaluatie van het kantoorwerk</h1>
      {user.email.toLowerCase() === reviewEmail && <SearchEvaluation ownerId={user.id} />}
      <div className="rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Nu</h2>
        <p className="my-2 text-sm">
          {run?.at
            ? "Laatste wachtcontrole " +
              new Date(run.at).toLocaleString("nl-NL", {
                timeZone: "Europe/Amsterdam",
              }) +
              " · " +
              run.checked +
              " gecontroleerd · " +
              run.changed +
              " gewijzigd · " +
              run.errors +
              " fouten"
            : "Nog geen wachtcontrole geregistreerd."}
        </p>
        <div className="flex flex-wrap gap-4">
          {current.map((c) => (
            <span key={c.state}>
              {c.state} · {c._count._all}
            </span>
          ))}
        </div>
        <h2 className="mt-4 font-semibold">Laatste 30 kalenderdagen</h2>
        <p className="text-sm">
          {times.length} verslagen aangeboden voor verwerking. Mediane tijd van
          eerste invoer tot afronden{" "}
          {median === null
            ? "nog onbekend"
            : median +
              " seconden (" +
              seconds.length +
              " metingen, inclusief onderbrekingen tot een uur)"}
          .
        </p>
        <div className="my-3 space-y-2 border-y py-3 text-sm">
          {groups.map((g) => (
            <p key={g.mode}>
              <b>
                {g.mode === "meten"
                  ? "Zonder voorinvulling"
                  : "Met voorinvulling"}
              </b>{" "}
              · {g.total} verslagen ·{" "}
              {g.n
                ? g.median + " sec. mediaan (" + g.n + " metingen)"
                : "nog geen tijdmeting"}{" "}
              · {g.offered} met herkende acties
              {g.mode === "voorstel"
                ? " · " + g.changed + " daarvan aangepast"
                : ""}
            </p>
          ))}
          <p>
            Vergelijk na minimaal twee weken en twintig bruikbare verslagen.
            Verschillen tussen medewerkers of soorten afspraken kunnen de tijden
            beïnvloeden.
          </p>
        </div>
        {counts.map((c) => (
          <div
            key={c.domain + c.action}
            className="flex justify-between border-b py-2 text-sm"
          >
            <span>
              {c.domain} · {c.action}
            </span>
            <b>{c._count._all}</b>
          </div>
        ))}
        <p className="mt-4 text-xs">
          Elke opgeslagen wijziging telt apart. Goedkeuren, kopiëren en
          handmatig afronden bewijzen geen aflevering.
        </p>
      </div>
      {admin && (
        <>
          <h2 className="text-lg font-semibold">Wijzigingslog</h2>
          <div className="flex flex-wrap gap-3 text-sm text-primary">
            {[
              "",
              "opvolging",
              "taak",
              "verslag",
              "concept",
              "herkomst",
              "instelling",
              "meting",
            ].map((k) => (
              <Link
                className={selected === k ? "font-bold" : "underline"}
                key={k}
                href={"/opvolging/evaluatie?bron=" + k}
              >
                {k || "Alles"}
              </Link>
            ))}
          </div>
          {rows.slice(0, 30).map((r) =>
            r.domain === "concept" &&
            !visible.some((v) => v.id === r.recordId) ? null : (
              <details
                key={r.id}
                className="rounded-lg border bg-white p-4 text-sm"
              >
                <summary className="cursor-pointer">
                  #{r.id} ·{" "}
                  {r.createdAt.toLocaleString("nl-NL", {
                    timeZone: "Europe/Amsterdam",
                  })}{" "}
                  · {names.find((n) => n.id === r.actor)?.name || r.actor} ·{" "}
                  {r.domain} · {r.action}
                </summary>
                <p className="break-all py-2 text-xs">
                  Dossier {r.recordId} · Bron {r.source || "handmatig"}
                </p>
                <div className="grid gap-2">
                  {Object.entries(
                    r.changes as Record<
                      string,
                      { van: unknown; naar: unknown }
                    >,
                  ).map(([k, v]) => (
                    <div key={k}>
                      <b>{k}</b>
                      <div className="grid gap-2 md:grid-cols-2">
                        {[v.van, v.naar].map((x, i) => (
                          <div
                            key={i}
                            className="whitespace-pre-wrap break-words rounded bg-slate-50 p-2"
                          >
                            <strong>{i ? "Na" : "Voor"}</strong>
                            <br />
                            {typeof x === "string"
                              ? x
                              : JSON.stringify(x, null, 2)}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            ),
          )}
          <div className="flex justify-between text-primary">
            {page > 1 && <Link href={url(page - 1)}>Vorige</Link>}
            {rows.length > 30 && <Link href={url(page + 1)}>Volgende</Link>}
          </div>
        </>
      )}
    </section>
  );
}
