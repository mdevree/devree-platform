import Link from "next/link";
import { redirect } from "next/navigation";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { reviewEmail } from "@/lib/listingSearch";
import { hubTab, tabs, type Params } from "@/lib/office/hub";
import { leesConcepten } from "@/lib/zoekerWerk";
import { Werkvak } from "@/components/kansen/ZoekerWerk";
import KansenBoard from "@/components/kansen/KansenBoard";
import EnergyLabelMonitor from "@/components/energy-labels/EnergyLabelMonitor";
import { SearchReviews } from "./move/SearchReviews";
import { WaitingSearch, SearchHistory, ChanceDrafts } from "./SearchStatus";
import OfficeList from "./OfficeList";
import MovePanel from "./move/MovePanel";
import Zoekers from "./Zoekers";

export const dynamic = "force-dynamic";
const sources = [
  ["acties", "Opvolgkansen"],
  ["zoekers", "Zoekers"],
  ["vroege-signalen", "Vroege signalen"],
] as const;
function Opportunities({ q }: { q: Params }) {
  const source = sources.find(([k]) => k === q.bron)?.[0] ?? "acties";
  return (
    <>
      <nav aria-label="Onderdelen van Kansen" className="flex flex-wrap gap-2">
        {sources.map(([k, label]) => (
          <Link
            key={k}
            href={"/opvolging?lijst=kansen&bron=" + k}
            prefetch={false}
            aria-current={k === source ? "page" : undefined}
            className="rounded-full border bg-white px-3 py-2 text-sm aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
          >
            {label}
          </Link>
        ))}
      </nav>
      {source === "zoekers" ? (
        <Zoekers />
      ) : source === "vroege-signalen" ? (
        <EnergyLabelMonitor />
      ) : (
        <KansenBoard
          key={JSON.stringify([q.kans, q.status])}
          initialStatus={typeof q.status === "string" ? q.status : undefined}
        />
      )}
    </>
  );
}
async function OtherDrafts({ email }: { email: string }) {
  const drafts = await leesConcepten(
    email,
    process.env.WHATSAPP_REPLY_OFFICE_ENABLED === "1",
  ).catch(() => null);
  return <Werkvak concept items={drafts} />;
}
export default async function Opvolging({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const actor = await whatsappMobileActor();
  if (!actor) redirect("/login");
  const q = await searchParams;
  const owner = actor.email.toLowerCase() === reviewEmail;
  const detail = !!(q.id || q.taak || q.project || q.afspraak);
  const focus = !detail && typeof q.move === "string" ? q.move : undefined;
  const tab = hubTab(q);
  const page = Math.min(
    10000,
    Math.max(1, Math.floor(Number(q.historie) || 1)),
  );
  return (
    <div
      className={
        "mx-auto min-w-0 space-y-4 pb-20 " +
        (tab === "kansen" ? "max-w-7xl" : "max-w-3xl")
      }
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-slate-950">Opvolging</h1>
        <div className="flex gap-4 text-sm font-medium text-primary">
          <Link href="/opvolging/evaluatie">Evaluatie</Link>
          <Link href="/opvolging/herkomst">Herkomst</Link>
        </div>
      </header>
      <nav
        aria-label="Opvolging"
        className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:grid-cols-4"
      >
        {tabs.map(([k, label]) => (
          <Link
            prefetch={false}
            key={k}
            href={k === "werk" ? "/opvolging" : "/opvolging?lijst=" + k}
            aria-current={!detail && !focus && tab === k ? "page" : undefined}
            className="flex min-h-11 items-center justify-center rounded-lg px-2 py-2 text-center text-sm font-semibold text-slate-700 hover:bg-slate-100 aria-[current=page]:bg-primary aria-[current=page]:text-white"
          >
            {label}
          </Link>
        ))}
      </nav>
      {detail ? (
        <OfficeList key={JSON.stringify(q)} detail />
      ) : focus ? (
        owner ? (
          <MovePanel key={focus} focus={focus} tab={tab} />
        ) : (
          <p>Alleen de beoordelaar kan deze aanvraag openen.</p>
        )
      ) : tab === "kansen" ? (
        <Opportunities q={q} />
      ) : (
        <div key={tab} className="space-y-4">
          {tab === "werk" && (
            <>
              {owner && <SearchReviews />}
              <OtherDrafts email={actor.email} />
            </>
          )}
          {tab === "wacht" && owner && <WaitingSearch />}
          {(tab === "werk" || tab === "wacht") && (
            <ChanceDrafts waiting={tab === "wacht"} />
          )}
          {tab === "archief" && (
            <>
              <div className="flex flex-wrap gap-4 text-sm font-medium text-primary">
                <Link href="/opvolging?lijst=kansen&status=done">
                  Afgeronde kansen
                </Link>
                <Link href="/opvolging?lijst=kansen&status=dismissed">
                  Afgewezen kansen
                </Link>
                <Link href="/digitale-medewerker?tab=concepten">
                  Overige concepten en verzendingen
                </Link>
              </div>
              {owner && <SearchHistory page={page} />}
            </>
          )}
          {owner && <MovePanel tab={tab} />}
          <OfficeList key={JSON.stringify(q)} />
        </div>
      )}
    </div>
  );
}
