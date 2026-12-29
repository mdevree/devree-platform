import { mailTotals, type MailReading } from "@/lib/office/searchMailMetrics";
import {
  firstChecks,
  searchReport,
  suggestions,
  mature,
  type Item,
} from "@/lib/office/searchReport";
import { localStamp } from "@/lib/office/time";
const date = (v: Date | number) =>
  localStamp(new Date(v))
    .replace("T", " ")
    .slice(5)
    .replace(/^(\d\d)-(\d\d)/, "$2-$1");
const pct = (n: number) =>
  n.toLocaleString("nl-NL", { maximumFractionDigits: 1 }) + "%";
const ratio = (a: number, b: number) =>
  b ? a + " van " + b : "Nog geen meting";
function mailDetail(m: MailReading) {
  if (m.status === "ouder")
    return "Verzonden vóór de reparatie. De oude bcc bevat dezelfde meetlinks.";
  if (m.status === "onbekend") return "Geen eenduidige Mautic-meting.";
  if (m.status !== "gemeten") return "Mautic meldt een verzendfout.";
  const label = (v: string) =>
    v === "mogelijk"
      ? "mogelijk"
      : v === "onzeker"
        ? "onzeker, buiten telling"
        : "geen signaal";
  return "Opening " + label(m.opening) + " · Klik " + label(m.click);
}
function MailSummary({ rows }: { rows: Item[] }) {
  const data = mailTotals(rows);
  if (!data.total) return null;
  const final = mailTotals(rows.filter((r) => r.elapsed));
  const live = mailTotals(rows.filter((r) => !r.elapsed));
  const value = (n: number) =>
    final.measured
      ? ratio(n, final.measured) + " (" + pct((100 * n) / final.measured) + ")"
      : "Nog geen meting";
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h3 className="font-semibold">E-mail via Mautic · eerste 14 dagen</h3>
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ["Mogelijke opening", final.opening, live.opening],
            ["Mogelijke klik", final.click, live.click],
          ] as const
        ).map(([label, g, pending]) => (
          <div key={label} className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs">{label}</p>
            <p className="font-semibold">
              {final.measured
                ? value(g.possible)
                : live.measured
                  ? "Nog geen eindcijfer"
                  : "Nog geen meting"}
            </p>
            {live.measured > 0 && (
              <p className="text-xs">
                Nog lopend · {ratio(pending.possible, live.measured)} mogelijk,{" "}
                {pending.excluded} onzeker
              </p>
            )}
            {final.measured > 0 && (
              <p className="text-xs text-slate-600">
                Na 14 dagen · {g.excluded} onzeker, niet als signaal geteld
              </p>
            )}
          </div>
        ))}
      </div>
      <p>
        {data.total} e-mails · {data.measured} meetbaar · {data.older} vóór de
        reparatie · {data.unknown} zonder koppeling · {data.failed}{" "}
        verzendfouten
      </p>
      {data.older > 0 && (
        <p className="text-slate-600">
          Bij oudere e-mails werkte de pixel niet en bevatte de bcc dezelfde
          meetlinks. Reacties blijven meetellen.
        </p>
      )}
      <details className="text-xs leading-relaxed text-slate-600">
        <summary className="cursor-pointer">
          Hoe betrouwbaar zijn deze cijfers?
        </summary>
        <p>
          De percentages gaan over alle meetbare e-mails na 14 dagen. Een
          onzeker signaal telt niet als opening of klik. De mail blijft in het
          totaal. Per e-mail telt elk signaal maximaal één keer. De
          kantoorversie van de standaardmail krijgt geen meetpixel of
          persoonlijke meetlinks. Vroege signalen in de eerste twee minuten,
          herkenbare scanners, mailproxy’s en twijfelachtige patronen tellen
          niet mee. Eén klik kan in Mautic ook een opening veroorzaken. Die
          opening laten we weg.
        </p>
        <p>
          De klik kan ook op een link in de ondertekening zijn. Automatische
          verzoeken zijn soms niet te onderscheiden en geblokkeerde afbeeldingen
          kunnen een opening verbergen. Alleen een antwoord telt als reactie.
          Deze signalen starten of stoppen geen opvolging.
        </p>
      </details>
    </section>
  );
}
function result(row: Item) {
  const m = row.m;
  if (m?.failed || row.mail?.status === "fout") return "Bezorgfout";
  if (!m) return "Meting ontbreekt";
  if (m.response) return m.signal + " · binnen " + m.minutes + " min";
  if (m.possible) return "Contact zonder zekere koppeling";
  return row.ready ? "Geen bevestigde reactie" : "Reactietermijn loopt";
}
function Details({ row: r }: { row: Item }) {
  const m = r.m;
  return (
    <details className="border-t py-3">
      <summary className="cursor-pointer break-words font-medium">
        {r.title}
        <span className="mt-1 block text-xs font-normal text-slate-600">
          {date(r.updatedAt)} ·{" "}
          {!r.net
            ? "Origineel ontbreekt"
            : r.net.exact
              ? "Ongewijzigd"
              : pct(r.net.percent) + " gewijzigd"}{" "}
          · {result(r)}
        </span>
      </summary>
      <div className="mt-3 space-y-2">
        {r.mail && <p>{mailDetail(r.mail)}</p>}
        {r.net && !r.net.exact && (
          <p>
            {r.net.changes} woordbewerkingen · {r.net.tags.join(" · ")}
          </p>
        )}
        {r.steps.map((s, i) => (
          <p key={i}>
            Wijziging {i + 1} · {s.by} · {pct(s.percent)} · {s.tags.join(" · ")}
          </p>
        ))}
        {m && (
          <p>
            Mautic bij controle op {date(m.checked)} ·{" "}
            {!m.baseline
              ? "Geen nulmeting"
              : m.linked
                ? m.linked + " nieuwe of gewijzigde wensen met bronbewijs"
                : m.changed
                  ? "Profiel gewijzigd, verband onbewezen"
                  : "Geen verschil in gemeten velden"}
            {m.newWishes > m.linked &&
              " · " + (m.newWishes - m.linked) + " andere gewijzigde wensen"}
            {m.topics.length > 0 &&
              " · Genoemd in reactie — " + m.topics.join(", ")}
            {m.overlap.length > 0 &&
              " · Ook nieuw onderwerp in profiel — " + m.overlap.join(", ")}
            {m.meeting && " · Afspraak geregistreerd"}
            {m.assignment && " · Aankoopopdracht geregistreerd"}
          </p>
        )}
        {r.stale && (
          <p className="text-amber-800">
            Controle ontbreekt of is verouderd. Buiten de resultaatvergelijking.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Eerste concept", r.initial],
            ["Verzonden", r.body],
          ].map(([label, text]) => (
            <div key={label} className="min-w-0 rounded-lg bg-slate-50 p-3">
              <strong>{label}</strong>
              <p className="mt-2 whitespace-pre-wrap break-words">
                {text ?? "Niet beschikbaar"}
              </p>
            </div>
          ))}
        </div>
      </div>
    </details>
  );
}
function Cohort({ name, rows }: { name: string; rows: Item[] }) {
  const g = mature(rows);
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <strong>{name}</strong>
      <p>
        {rows.length} verzonden · {g.total} gemeten na 14 dagen
      </p>
      {g.total > 0 && (
        <p>
          Reactie bij {ratio(g.answers, g.total)} · Woonwens met bronbewijs bij{" "}
          {ratio(g.wishes, g.base)} ({g.base} met nulmeting)
        </p>
      )}
    </div>
  );
}
export default async function SearchEvaluation({
  ownerId,
}: {
  ownerId: string;
}) {
  const report = await searchReport(ownerId).catch(() => null);
  if (!report)
    return <p>De meting van zoekadviezen is tijdelijk niet beschikbaar.</p>;
  const { sent, open, skipped, other, uncertain } = report;
  const known = sent.filter((r) => r.net),
    changed = known.filter((r) => !r.net!.exact);
  const checked = sent.filter(
    (r) => r.m && !r.m.failed && r.mail?.status !== "fout" && !r.stale,
  );
  const replies = checked.filter((r) => r.m?.response);
  const dates = [...new Set(sent.map((r) => r.week))];
  const initial = firstChecks(sent);
  const weeks = dates.map((day) => ({
    day,
    rows: sent.filter((r) => r.week === day),
  }));
  const counts = [
    [
      "Ongewijzigd verzonden",
      ratio(known.length - changed.length, known.length),
    ],
    ["Aangepast", ratio(changed.length, known.length)],
    ["Bevestigde reactie tot nu toe", ratio(replies.length, checked.length)],
    [
      "Nieuwe of gewijzigde wens met bronbewijs",
      ratio(
        checked.filter((r) => r.m?.linked).length,
        checked.filter((r) => r.m?.baseline).length,
      ),
    ],
  ];
  const last = Math.max(0, ...sent.map((r) => r.m?.checked ?? 0));
  const steps = sent.flatMap((r) => r.steps);
  return (
    <section className="space-y-4 rounded-xl border bg-white p-4 text-sm sm:p-5">
      <header>
        <h2 className="text-lg font-semibold">Persoonlijke zoekadviezen</h2>
        <p className="text-slate-600">
          Afgelopen 84 dagen · {sent.length} verzonden · {open} open · {skipped}{" "}
          overgeslagen · {other} afgehandeld of vervallen · {uncertain}{" "}
          onbevestigd
        </p>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {counts.map(([label, value]) => (
          <div
            key={label}
            className="rounded-lg bg-emerald-50 p-3 text-emerald-950"
          >
            <p className="text-lg font-semibold">{value}</p>
            <p className="text-xs">{label}</p>
          </div>
        ))}
      </div>
      <div>
        <h3 className="font-semibold">Hoeveel moest er veranderen?</h3>
        <p>
          {changed.filter((r) => r.net!.percent < 10).length} onder 10% ·{" "}
          {
            changed.filter((r) => r.net!.percent >= 10 && r.net!.percent < 30)
              .length
          }{" "}
          van 10 tot 30% · {changed.filter((r) => r.net!.percent >= 30).length}{" "}
          vanaf 30% · {sent.length - known.length} zonder origineel
        </p>
        <p className="mt-1 text-slate-600">
          {steps.length} tekstwijzigingen tussendoor of bij akkoord.{" "}
          {[...new Set(steps.map((s) => s.by))]
            .map(
              (by) => by + " (" + steps.filter((s) => s.by === by).length + ")",
            )
            .join(" · ")}
        </p>
      </div>
      <MailSummary rows={sent} />
      <div>
        <h3 className="font-semibold">Wat leverde de vraag op?</h3>
        <p>
          {sent.filter((r) => !r.elapsed).length} binnen de reactietermijn ·{" "}
          {checked.filter((r) => r.m?.possible && !r.m.response).length} met
          alleen los contact ·{" "}
          {sent.filter((r) => r.m?.failed || r.mail?.status === "fout").length}{" "}
          bekende bezorgfouten ·{" "}
          {sent.filter((r) => r.stale || (r.elapsed && !r.ready)).length}{" "}
          onvolledige metingen
        </p>
        <p className="my-1">
          {[...new Set(replies.map((r) => r.m?.signal))]
            .map(
              (s) =>
                s +
                " (" +
                replies.filter((r) => r.m?.signal === s).length +
                ")",
            )
            .join(" · ")}
        </p>
        <p>
          {checked.filter((r) => !r.m?.baseline).length} zonder nulmeting ·{" "}
          {checked.filter((r) => r.m?.changed).length} met profielverschil ·{" "}
          {checked.filter((r) => r.m?.overlap.length).length} met hetzelfde
          nieuwe onderwerp in reactie en profiel
        </p>
        <p className="mt-1 text-slate-600">
          Binnen 14 dagen geregistreerd bij dezelfde relatie ·{" "}
          {checked.filter((r) => r.m?.meeting).length} met afspraak ·{" "}
          {checked.filter((r) => r.m?.assignment).length} met aankoopopdracht.
          Het verband met het bericht is onzeker.
        </p>
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Eerste zoekcheck na 14 dagen</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <Cohort
            name="Met vraag naar voorbeelden"
            rows={initial.filter((r) => r.example)}
          />
          <Cohort
            name="Overige zoekchecks"
            rows={initial.filter((r) => !r.example)}
          />
        </div>
        <p className="mt-2 text-xs text-slate-600">
          Indeling op woorden in de verzonden tekst. Verschillen in doelgroep en
          kleine aantallen beperken de vergelijking. Vervolgtermijnen tellen
          niet mee.
        </p>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">
          Resultaat per kanaal en tekstwijziging na 14 dagen
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Cohort
            name="E-mail"
            rows={sent.filter((r) => r.title.endsWith(" · E-mail"))}
          />
          <Cohort
            name="WhatsApp"
            rows={sent.filter((r) => r.title.endsWith(" · WhatsApp"))}
          />
          <Cohort name="Ongewijzigd" rows={known.filter((r) => r.net!.exact)} />
          <Cohort name="Aangepast" rows={changed} />
        </div>
      </details>
      <div>
        <h3 className="mb-2 font-semibold">Per verzendweek</h3>
        {weeks.map(({ day, rows }, idx) => {
          const tips = suggestions(rows);
          return (
            <details key={day} open={idx === 0} className="border-t py-3">
              <summary className="cursor-pointer font-medium">
                Vanaf {day.split("-").reverse().join("-")} · {rows.length}{" "}
                verzonden · {rows.filter((r) => r.net && !r.net.exact).length}{" "}
                aangepast · {rows.filter((r) => replies.includes(r)).length} met
                reactie
              </summary>
              <div className="my-3 rounded-lg bg-slate-50 p-3">
                {tips.length
                  ? tips.map((t) => (
                      <p key={t.label}>
                        <strong>
                          {t.label} bij {t.count} relaties.
                        </strong>{" "}
                        {t.tip}
                      </p>
                    ))
                  : "Nog geen terugkerende wijziging bij twee verschillende relaties."}
              </div>
              {rows.map((r) => (
                <Details key={r.id} row={r} />
              ))}
            </details>
          );
        })}
      </div>
      <details className="text-xs leading-relaxed text-slate-600">
        <summary className="cursor-pointer">
          Hoe we meten{last ? " · Laatste controle " + date(last) : ""}
        </summary>
        <p>
          We vergelijken het eerste concept met de goedgekeurde berichttekst.
          Elke invoeging, vervanging of verwijdering van een woord telt één
          keer, gedeeld door het langste aantal woorden. Alleen opmaak,
          hoofdletters of leestekens kunnen 0% geven. Wijzigingen per versie
          staan apart. Een kantooraccount zegt op zichzelf niets over de persoon
          die de tekst aanpaste.
        </p>
        <p>
          Een uniek citaat in e-mail of een direct WhatsApp-antwoord met
          berichtnummer koppelt de reactie. We meten de eerste reactietijd en
          duiden de laatste gekoppelde reactie. De controle loopt één extra dag
          voor vertraagde verwerking. Profielverschillen tonen de stand bij
          controle. Alleen een nieuwe actieve wens met passende reactiebron en
          brondatum binnen 14 dagen telt mee. Een genoemd onderwerp alleen is
          onvoldoende. Openingen en klikken tellen apart. Suggesties veranderen
          de werkwijze niet automatisch.
        </p>
      </details>
    </section>
  );
}
