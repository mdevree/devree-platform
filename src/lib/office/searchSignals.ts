import type { SearchMemory } from "../profile/searchMemory";
import { feedbackReason, type SearchFeedback } from "../profile/searchFeedback";
import { localDay } from "./time";
import { DAY, digest } from "./moveRules";

export type Result = {
  isLiked: boolean | null;
  searchResultStatus: string | null;
  exchangeObjectId: string;
  dateSent: Date | null;
  dateViewed: Date | null;
  dateContactFormClicked: Date | null;
  objectPrice: number | null;
  matchingPercentage: number | null;
};
export type Drop = {
  id: string;
  address: string;
  old: number;
  price: number;
  day: string;
  visited: boolean;
};
type Message = { direction: string; body: string; createdAt: Date };
export type Cause = {
  key: string;
  title: string;
  reason: string;
  body: string;
  weight: number;
  when: Date;
  project?: string;
};
export function decrease(raw: string, current: number | null) {
  const part = raw.split(/Prijsverloop/i);
  if (part.length !== 2) return null;
  const rows = Array.from(
    part[1].matchAll(
      /(?:Aangemeld voor|Gewijzigd naar)\s*\(Koop\)\s*€\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,-|,00)?\s+op\s+(\d\d)-(\d\d)-(\d{4})/gi,
    ),
  );
  if (
    rows.length < 2 ||
    rows.length !==
      (part[1].match(/Aangemeld voor|Gewijzigd naar/gi) || []).length
  )
    return null;
  const prices = rows.map((r) => ({
    price: Number(r[1].replaceAll(".", "")),
    day: [r[4], r[3], r[2]].join("-"),
  }));
  if (
    prices.some(
      (p, i) =>
        !Number.isSafeInteger(p.price) ||
        !p.price ||
        !Number.isFinite(Date.parse(p.day)) ||
        new Date(p.day).toISOString().slice(0, 10) !== p.day ||
        (i > 0 && prices[i - 1].day >= p.day),
    )
  )
    return null;
  const { price, day } = prices.at(-1)!,
    old = prices.at(-2)!.price;
  return current === price && old > price ? { old, price, day } : null;
}
const priceQuestion =
  "Is deze woning voor u interessant, of zoekt u toch iets anders?";
const euros = (n: number) => "€ " + n.toLocaleString("nl-NL");
const sign = "\n\nMet vriendelijke groet,\nMelvin de Vree";
const stop =
  /\b(stop|niet meer|geen|niet (?:sturen|mailen|benaderen|op de hoogte)|gekocht|afmelden|unsubscribe|bought|no longer|don['’]t|do not|not interested|no more|leave me alone)\b/i;
export type Alternative = {
  when: Date;
  object: string;
  feature: string;
  previous?: string;
  wanted?: number;
};
export function improved(
  field: string,
  wanted: number,
  old: number | null,
  current: number | null,
) {
  if (
    !old ||
    !current ||
    !Number.isFinite(wanted) ||
    old >= wanted ||
    current < wanted
  )
    return null;
  if (field === "bedrooms") return "slaapkamers";
  if (field === "living_space") return "woonoppervlakte";

  return null;
}
// Do not reopen an answered general question. A concrete new listing change
// may justify a different question, never a new message solely because of a reply.
export function followThrough(
  c: Cause,
  f: SearchFeedback,
  now: Date,
  freshAlternative = false,
): Cause | null {
  if (f.controle) return null;
  const price = c.key.startsWith("prijs/"),
    alternative = c.key.startsWith("alternatief/");
  const last = f.bevestigd?.datum;
  const boundary = f.besproken;
  if (f.besproken) {
    if (c.project || c.key.startsWith("selectie/")) return null;
    if (price && localDay(c.when) <= localDay(f.besproken)) return null;
    if (alternative && !freshAlternative) return null;
    if (c.key.startsWith("vraag/") && boundary && c.when <= boundary)
      return null;
  }
  const note = feedbackReason(f);
  const reason = note ? note + " " + c.reason : c.reason;
  const recent = last && last <= now && +now - +last <= 30 * DAY;
  let body = c.body;
  if (recent && price) {
    body = body.replace(
      priceQuestion,
      "U liet me weten dat u nog op zoek was. Zou u deze woning voor de nieuwe prijs overwegen?",
    );
  } else if (recent && alternative && freshAlternative) {
    body =
      "Goedendag,\n\nU liet me weten dat u nog op zoek was. Zit er bij de woningen die u sindsdien van ons heeft ontvangen al iets dat beter past?" +
      sign;
  }
  return { ...c, reason, body };
}

// Called only after a fresh cause and a verified contact. A historic topic
// can inform a question, never a claim about a buyer or a property.
export function applySearchHistory(
  c: Cause,
  context: {
    summary?: SearchMemory["summary"];
    motives?: string[];
    wishes?: { onderwerp: string }[];
    previous?: string[];
    budget?: boolean;
  },
): Cause | null {
  const { summary: h, previous = [], wishes = [], motives = [] } = context;
  const generic = c.key.startsWith("selectie/");
  if (
    (generic || c.project) &&
    previous.some(
      (t) =>
        t === "Aansluiting van de zoekopdracht" ||
        t === "Verkoopgesprek en zoektocht",
    )
  )
    return null;
  const topic =
    wishes[0]?.onderwerp ??
    h?.afwijzingOnderwerpenControleren[0] ??
    h?.oudereMailOnderwerpenControleren[0]?.onderwerp ??
    motives[0];
  const price = c.key.startsWith("prijs/");
  if (!generic) {
    const check =
      price && context.budget
        ? "Toets budget opnieuw. "
        : topic
          ? "Controleer " + topic + ". "
          : "";
    return check ? { ...c, reason: check + c.reason } : c;
  }
  // Viewing activity alone is not a request for help. Only ask how to
  // improve a selection when there is a specific preference or rejection.
  if (!topic && !h?.afgewezen) return null;
  const reason = [
    h?.langdurig ? "Zoekopdracht sinds " + h.sinds + "." : "",
    topic ? "Controleer " + topic + "." : "",
    context.budget ? "Toets budget opnieuw." : "",
    "Controleer eerder contact.",
  ]
    .filter(Boolean)
    .join(" ");
  const question = topic
    ? "Welke wens weegt voor u op dit moment het zwaarst? Dan kijk ik graag even mee of de selectie daar nog bij past."
    : "Wat miste u tot nu toe vooral bij de woningen die we hebben toegestuurd? Ik denk graag even met u mee.";
  return { ...c, reason, body: "Goedendag,\n\n" + question + sign };
}

export function choice({
  results,
  now,
  messages,
  sale,
  alternativeMatch,
  drop,
  name,
  searcher,
  priceOnly,
}: {
  results: Result[];
  now: Date;
  messages: Message[];
  sale?: { project: string; when: Date };
  drop?: Drop;
  alternativeMatch?: Alternative;
  name: string;
  searcher: string;
  priceOnly?: boolean;
}): Cause | null {
  const recent = new Date(+now - 14 * DAY);
  const sent = results.filter(
    (r) =>
      r.isLiked !== false &&
      r.searchResultStatus === "SENT" &&
      r.dateSent &&
      r.dateSent >= recent &&
      r.dateSent <= now,
  );
  const active = sent.filter(
    (r) => r.dateViewed && r.dateViewed >= r.dateSent! && r.dateViewed <= now,
  );
  const last = messages.find((m) => m.direction === "INBOUND");
  if (
    messages.some((m) => m.direction === "INBOUND" && stop.test(m.body)) ||
    results.some(
      (r) => r.dateContactFormClicked && r.dateContactFormClicked >= recent,
    )
  )
    return null;
  if (!priceOnly && sale && active.some((r) => r.dateViewed! > sale.when))
    return {
      key: "verkoop/" + sale.project,
      title: "Verkoopgesprek en zoektocht",
      reason:
        "Verkoopafspraak " +
        localDay(sale.when) +
        ". Controleer wat is afgesproken. Houd het algemeen, zonder prijzen of woningtips.",
      weight: 4,
      when: sale.when,
      project: sale.project,
      body:
        "Goedendag,\n\nHoe gaat het met de zoektocht naar een andere woning? Als u ergens over wilt overleggen, denk ik graag met u mee." +
        sign,
    };
  if (
    !priceOnly &&
    last &&
    last.createdAt >= new Date(+now - 90 * DAY) &&
    sent.some((r) => r.dateSent! > last.createdAt)
  ) {
    const en =
      /\b(please let me know|keep me posted|please send|let me know if)\b/i.test(
        last.body,
      );
    const ask =
      en ||
      /\b(houd (?:mij|me|ons) (?:graag )?op de hoogte|laat (?:me|ons|mij) (?:graag )?(?:even )?weten|stuur (?:me|ons|mij) (?:graag )?)\b/i.test(
        last.body,
      );
    const alternative =
      /\b(ander\w*|alternatie\w*|other|something else|similar|vergelijkbaar\w*|nieuw aanbod|homes|properties)\b/i.test(
        last.body,
      );
    if (
      ask &&
      alternative &&
      !/\b(niet|nooit|never|not looking)\b/i.test(last.body)
    ) {
      const first = /^[\p{L}'-]{2,30}$/u.test(name) ? " " + name : "";
      return {
        key: "vraag/" + digest([last.createdAt, last.body]),
        weight: 5,
        when: last.createdAt,
        title: "Gevraagd om alternatieven",
        reason:
          "Inkomende WhatsApp van " +
          localDay(last.createdAt) +
          ". Sindsdien is er aanbod toegestuurd. Controleer of de vraag nog speelt.",
        body: en
          ? "Hello" +
            first +
            ",\n\nYou asked me to keep an eye out for other homes" +
            (/\b(?:same|similar) price range\b/i.test(last.body)
              ? " in a similar price range"
              : "") +
            ". Did any of the homes we sent you recently feel like a good fit?\n\nKind regards,\nMelvin de Vree"
          : "Goedendag,\n\nU vroeg me om mee te kijken naar andere woningen. Zat er tussen de woningen die we u de afgelopen tijd hebben toegestuurd iets dat u aansprak?" +
            sign,
      };
    }
  }
  if (
    !priceOnly &&
    alternativeMatch &&
    sent.some(
      (r) =>
        r.exchangeObjectId === alternativeMatch.object &&
        r.dateSent! > alternativeMatch.when,
    )
  ) {
    return {
      key:
        "alternatief/" +
        digest([searcher, alternativeMatch.feature, alternativeMatch.when]),
      weight: 3,
      when: alternativeMatch.when,
      title: "Alternatief bij een woonwens",
      reason:
        "Toegestuurd alternatief past beter bij de wens voor " +
        alternativeMatch.feature +
        ". Controleer de reden van de eerdere afwijzing.",
      body:
        "Goedendag,\n\nHoe vindt u de woningen die we u de afgelopen tijd hebben toegestuurd? Ik hoor graag wat er voor u nog aan de selectie kan verbeteren." +
        sign,
    };
  }
  if (drop) {
    return {
      key: "prijs/" + drop.id + "/" + drop.day,
      weight: drop.visited ? 3 : 2,
      when: new Date(drop.day + "T12:00Z"),
      title: "Vraagprijs verlaagd",
      reason:
        drop.address +
        " · " +
        localDay(new Date(drop.day)) +
        " van " +
        euros(drop.old) +
        " naar " +
        euros(drop.price) +
        ". " +
        (drop.visited ? "Eerdere afspraak bij dit adres. " : "") +
        "Controleer aanbod en wensen.",
      body:
        "Goedendag,\n\nDe vraagprijs van " +
        drop.address +
        " is verlaagd van " +
        euros(drop.old) +
        " naar " +
        euros(drop.price) +
        ". " +
        priceQuestion +
        sign,
    };
  }
  if (priceOnly) return null;
  if (
    new Set(active.map((r) => r.exchangeObjectId)).size >= 3 &&
    new Set(active.map((r) => localDay(r.dateViewed!))).size >= 2
  ) {
    return {
      key: "selectie/" + searcher,
      weight: 1,
      when: new Date(Math.max(...active.map((r) => +r.dateSent!))),
      title: "Aansluiting van de zoekopdracht",
      reason:
        "Meerdere woningen toegestuurd en activiteit op verschillende dagen. Controleer eerst of hulp bij de selectie is afgesproken.",
      body:
        "Goedendag,\n\nSluiten de woningen die we u de laatste tijd toesturen aan bij uw wensen, of kunnen we de zoekopdracht nog iets aanpassen?" +
        sign,
    };
  }
  return null;
}
