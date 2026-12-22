import { callNameFilter, resolveCallNames } from "@/lib/callContactNames";
import { visibleCallHistory, callSearch } from "@/lib/callHistoryFilter";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { OfficeNote } from "./OfficeNote";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kantoorgesprekken · De Vree" };

const listPath = "/mobile/gesprekken";
const pageSize = 30;
const button = "inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-medium";
const time = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
const day = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
const fields = { id: true, callId: true, timestamp: true, direction: true, reason: true, status: true,
  contactName: true, callerName: true, callerNumber: true, destinationNumber: true, mauticContactId: true,
  project: { select: { name: true } }, _count: { select: { notes: true } } } as const;

type Summary = { mauticContactId: number | null; contactMissing: boolean; callId: string; direction: string; contactName: string | null; callerName: string | null; callerNumber: string; destinationNumber: string; status: string; reason: string | null };
function describe(call: Summary) {
  const incoming = call.direction === "inbound";
  const number = incoming ? call.callerNumber : call.destinationNumber;
  const name = call.contactMissing ? "Contactkaart ontbreekt" : call.contactName ||
    (call.mauticContactId ? "Gekoppeld contact" : null) || (incoming ? call.callerName : null) || number || "Onbekend nummer";
  const outcomes: Record<string, string> = { completed: "Verbonden", answered: "Verbonden", "no-answer": "Geen antwoord", busy: "In gesprek", cancelled: "Afgebroken" };
  const outcome = call.status === "ringing" ? "Gaat over" : call.status === "in-progress" ? "In gesprek" : outcomes[call.reason ?? ""] ?? "Afloop onbekend";
  return { name, number, outcome: call.callId.startsWith("mobile:") ? "Mobiel vastgelegd" : outcome, direction: incoming ? "Inkomend" : "Uitgaand" };
}

type Params = Promise<{ q?: string; p?: string; oproep?: string }>;
export default async function Page({ searchParams }: { searchParams: Params }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?gesprekken=1");
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Math.min(100000, Math.floor(Number(params.p)) || 1));
  function link(p: number, call?: string) {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (p > 1) query.set("p", String(p));
    if (call) query.set("oproep", call);
    return query.size ? listPath + "?" + query : listPath;
  }

  if (typeof params.oproep === "string") {
    const storedCall = await prisma.call.findUnique({ where: { id: params.oproep, NOT: { id: { startsWith:"pbxspraak-" } } }, select: { ...fields,
      notes: { orderBy: { createdAt: "desc" }, select: { id: true, note: true, createdAt: true, createdBy: true } } } });
    if (!storedCall) return <main className="p-4"><p>Oproep niet gevonden.</p><Link className={button} href={link(page)}>Terug naar gesprekken</Link></main>;
    const [call] = await resolveCallNames([storedCall]);
    const { name, number, outcome, direction } = describe(call);
    const dialNumber = number.replace(/[() .-]/g, "");
    return <main className="mx-auto max-w-xl space-y-5 p-4">
      <Link className="inline-flex min-h-11 items-center text-primary" href={link(page)}>‹ Kantoorgesprekken</Link>
      <header><p className="text-sm text-gray-600">{day.format(call.timestamp)} · {time.format(call.timestamp)}</p>
        <h1 className="break-words text-2xl font-bold">{name}</h1>
        <p>{direction} · {outcome}</p>{number && name !== number && <p>{number}</p>}
        {outcome === "Verbonden" && <p className="mt-1 text-sm text-gray-600">De kantoorlijn registreerde een verbinding. Bij doorschakelen kan de uitkomst op jouw toestel verschillen.</p>}</header>
      {/^\+?\d{6,15}$/.test(dialNumber) && <a className={button} href={"tel:" + dialNumber}>Terugbellen</a>}
      {call.project && <p><strong>Dossier</strong> · {call.project.name}</p>}
      {call.mauticContactId && !call.contactMissing && <Link className={button} href={'/mobile/contact-card?id=' + call.mauticContactId + '&weergave=historie'}>Klantkaart en contacthistorie</Link>}
      <section><h2 className="mb-2 font-semibold">Notities bij deze oproep</h2>
        {call.notes.length === 0 && <p className="text-gray-600">Nog geen notitie.</p>}
        {call.notes.map(note => <article key={note.id} className="border-b py-3"><p className="whitespace-pre-wrap break-words">{note.note}</p>
          <p className="mt-1 text-xs text-gray-600">{note.createdBy} · {day.format(note.createdAt)} · {time.format(note.createdAt)}</p></article>)}</section>
      <OfficeNote key={call.id} callId={call.id} userId={session.user.id}/>
    </main>;
  }


  const storedCalls = await prisma.call.findMany({
    where: { AND: [{ NOT: { id: { startsWith:"pbxspraak-" } } }, visibleCallHistory(), callSearch(q, await callNameFilter(q))] },
    orderBy: [{ timestamp: "desc" }, { id: "desc" }], take: pageSize + 1, skip: (page - 1) * pageSize, select: fields,
  });
  const calls = await resolveCallNames(storedCalls.slice(0, pageSize));
  return <main className="mx-auto max-w-xl px-4 pb-8">
    <h1 className="sr-only">Kantoorgesprekken</h1>
    <form action={listPath} className="flex items-center gap-2 py-3">
      <input type="search" aria-label="Zoek op naam, nummer of dossier" placeholder="Naam, nummer of dossier" name="q" defaultValue={q} maxLength={100} className="min-w-0 flex-1 rounded-lg border bg-white p-2.5 text-base"/>
      <button className={button}>Zoek</button>{q && <Link href={listPath} className={button}>Wis</Link>}
    </form>
    {calls.length === 0 && <p className="py-6 text-gray-600">{q ? "Geen oproepen gevonden voor deze zoekopdracht." : "Geen kantoorgesprekken gevonden op deze pagina."}</p>}
    {calls.map((call, index) => {
      const label = day.format(call.timestamp);
      const heading = index === 0 || day.format(calls[index-1].timestamp) !== label;
      const { name, direction, outcome } = describe(call);
      return <div key={call.id}>{heading && <h2 className="mt-4 border-b pb-2 text-sm font-semibold text-gray-600">{label}</h2>}
        <Link prefetch={false} href={link(page,call.id)} className="block border-b py-3">
          <div className="flex items-baseline justify-between gap-2"><strong className="break-words">{name}</strong><time className="text-sm tabular-nums text-gray-600">{time.format(call.timestamp)}</time></div>
          <p className="text-sm text-gray-600">{direction} · {outcome}{call._count.notes > 0 && " · Met notitie"}</p>
          {call.project && <p className="break-words text-sm text-primary">{call.project.name}</p>}
        </Link></div>;
    })}
    <nav aria-label="Gesprekspagina’s" className="mt-5 flex justify-between">{page > 1 && <Link className={button} href={link(page-1)}>Vorige</Link>}{storedCalls.length > pageSize && <Link className={button} href={link(page+1)}>Meer gesprekken</Link>}</nav>
  </main>;
}
