import { activeOpportunityIds } from "@/lib/activeOpportunities";
import { chanceInWork } from "@/lib/office/chance";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { waitingSearch } from "@/lib/office/searchReview";
import { followPrefix } from "@/lib/office/searchCheck";
const format = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam",
  dateStyle: "medium",
  timeStyle: "short",
});
const box = "rounded-xl border border-slate-200 bg-white p-4 space-y-3";
export async function WaitingSearch() {
  const rows = await waitingSearch().catch(() => null);
  if (!rows)
    return <p role="alert">Reactietermijnen konden niet worden geladen.</p>;
  return (
    <section className={box}>
      <h2 className="text-lg font-semibold">
        Wachten op reactie · {rows.length}
      </h2>
      <p className="text-sm text-slate-600">
        Na de termijn controleert Kantoor of er contact is geweest. Een
        vervolgpoging voer je zelf uit.
      </p>
      <ul className="divide-y divide-slate-100">
        {rows.map((t) => (
          <li key={t.id} className="py-3">
            <strong className="block font-medium">{t.name}</strong>
            {t.attempt && <p className="text-sm">{t.attempt}</p>}
            <p className="text-sm">
              {t.next} vanaf {format.format(t.from)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
export async function SearchHistory({ page }: { page: number }) {
  const limit = 25;
  const rows = await prisma.officeReview
    .findMany({
      where: {
        kind: "zoekadvies",
        state: {
          in: [
            "verzonden",
            "afgehandeld",
            "overgeslagen",
            "extern_gestopt",
            "vervallen",
          ],
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit + 1,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        state: true,
        contactId: true,
        sourceKey: true,
        body: true,
      },
    })
    .catch(() => null);
  if (!rows)
    return (
      <p role="alert">Historie van zoekadviezen kon niet worden geladen.</p>
    );
  return (
    <section className={box}>
      <h2 className="text-lg font-semibold">Zoekadviezen en vervolgrondes</h2>
      {!rows.length && <p>Geen eerdere zoekadviezen op deze pagina.</p>}
      {rows.slice(0, limit).map((r) => (
        <details key={r.id} className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer break-words">
            <span className="font-semibold">{r.title}</span>
            <span className="block text-slate-600">
              {r.state === "extern_gestopt"
                ? "Beëindiging geregistreerd"
                : r.state}{" "}
              · {format.format(r.updatedAt)}
            </span>
          </summary>
          {(!r.sourceKey.startsWith(followPrefix) ||
            /^(Gebeld zonder gehoor|Handmatig geappt) op /.test(r.body)) && (
            <p className="my-3 whitespace-pre-wrap break-words">{r.body}</p>
          )}
          {r.contactId && (
            <a
              target="_blank"
              rel="noreferrer"
              className="underline"
              href={
                "https://connect.devreemakelaardij.nl/s/contacts/view/" +
                r.contactId
              }
            >
              Relatie bekijken
            </a>
          )}
        </details>
      ))}
      <div className="flex gap-4 text-sm underline">
        {page > 1 && (
          <Link href={"/opvolging?lijst=archief&historie=" + (page - 1)}>
            Vorige zoekadviezen
          </Link>
        )}
        {rows.length > limit && (
          <Link href={"/opvolging?lijst=archief&historie=" + (page + 1)}>
            Meer zoekadviezen
          </Link>
        )}
      </div>
    </section>
  );
}

export async function ChanceDrafts({ waiting }: { waiting: boolean }) {
  const candidates = await prisma.actionOpportunity
    .findMany({
      where: {
        status: { in: ["open", "picked_up"] },
        draftStatus: waiting ? "requested" : "ready",
      },
      select: {
        id: true,
        title: true,
        draftText: true,
        draftChannel: true,
        status: true,
      },
      orderBy: [{ draftRequestedAt: "asc" }, { id: "asc" }],
    })
    .catch(() => null);
  const active = candidates?.some((c) => c.status === "open")
    ? await activeOpportunityIds().catch(() => null)
    : [];
  if (!candidates || !active)
    return <p role="alert">Concepten bij kansen konden niet worden geladen.</p>;
  const rows = candidates.filter((r) =>
    chanceInWork(r.status, active.includes(r.id)),
  );
  if (!rows.length) return null;
  return (
    <section className={box}>
      <h2 className="text-lg font-semibold">
        {waiting ? "Concept aangevraagd" : "Concepten bij kansen"} ·{" "}
        {rows.length}
      </h2>
      {rows.map((r) => (
        <article
          id={"kansconcept-" + r.id}
          key={r.id}
          className="space-y-2 border-t pt-3 text-sm"
        >
          <h3 className="font-semibold">
            {r.title} · {r.draftChannel === "whatsapp" ? "WhatsApp" : "E-mail"}
          </h3>
          {waiting ? (
            <p>
              Er is nog geen concept ontvangen. Controleer de verwerking bij
              twijfel.
            </p>
          ) : (
            <>
              <p>
                Controleer eerst of de kans nog actueel is. Alleen voor
                handmatig gebruik.
              </p>
              <p className="whitespace-pre-wrap break-words">{r.draftText}</p>
            </>
          )}
          <Link
            className="underline"
            href={
              "/opvolging?lijst=kansen&kans=" +
              encodeURIComponent(r.id) +
              "&status=" +
              r.status
            }
          >
            Kans bekijken
          </Link>
        </article>
      ))}
    </section>
  );
}
