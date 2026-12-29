import { DAY } from "../office/moveRules";
import { localDay, localInstant } from "../office/time";
import type { serviceMail } from "./serviceHistory";
import { profileWishes } from "./searchFeedback";
import { preferenceHistory } from "./preserve";
import { activePreferences } from "../whatsappPreferences";
import { isDeepStrictEqual } from "node:util";

type Fields = Record<string, unknown>;
const obj = (x: unknown): Fields =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {};
const rows = (x: unknown): Fields[] => (Array.isArray(x) ? x.map(obj) : []);
const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const day = (x: unknown) => text(x).slice(0, 10);
const valid = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !!localInstant(s + "T00:00");
const featureNames: Record<string, string> = {
  private_parking: "eigen parkeerplaats",
  ev_charging: "laadmogelijkheid",
  tool_storage: "bergruimte",
  garage: "garage",
  garden: "tuin",
  bedrooms: "slaapkamers",
  living_space: "woonoppervlakte",
  location: "locatie",
  condition: "onderhoud",
  accessibility: "toegankelijkheid",
};
const topics: [string, RegExp][] = [
  ["garage", /\bgarage(?:box)?\b/i],
  ["bergruimte", /\b(?:berging|opslagruimte|schuur|bergruimte)\b/i],
  ["parkeren", /\b(?:parkeer\w*|oprit)\b/i],
  ["tuin", /\btuin\b/i],
  ["slaapkamers", /\bslaapkamer\w*\b/i],
  [
    "ruimte",
    /\b(?:klein|groot|groter|kleiner|woonruimte|woonoppervlak\w*|ruimte)\b/i,
  ],
  ["ligging", /\b(?:locatie|ligging|wijk|omgeving|buurt)\b/i],
  ["onderhoud", /\b(?:onderhoud|verbouw\w*|klus\w*)\b/i],
  ["gelijkvloers", /\b(?:trap|lift|gelijkvloers)\b/i],
  ["prijs", /\b(?:prijs|duur|budget)\b/i],
];
export function tags(value: string) {
  return topics.filter(([, re]) => re.test(value)).map(([t]) => t);
}
const key = (x: unknown) =>
  text(x)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

type Link = {
  searcherId: string;
  relationSystemId: string | null;
  lastSyncedAt: Date;
};
// Reuse the contact's mirrored data. Never mix a different or completed search
// into an active one, and do not infer duration from a sync or import timestamp.
export function currentSearch(
  search: Fields,
  links: Link[],
  systemId: string | null,
  now: Date,
) {
  const active = rows(obj(search.realworks).searchers).filter(
    (s) => s.status === "LOPEND" && s.type === "BUYING",
  );
  if (
    links.length !== 1 ||
    active.length !== 1 ||
    !systemId ||
    links[0].relationSystemId !== systemId ||
    links[0].lastSyncedAt < new Date(+now - DAY) ||
    links[0].searcherId !== active[0].searcherId
  )
    return;
  const s = active[0],
    source = obj(s.sourceDetails),
    date = day(source.dateIn ?? obj(s.criteria).dateIn);
  if (!valid(date) || date > localDay(now)) return;
  return {
    id: links[0].searcherId,
    start: localInstant(date + "T00:00")!,
    s,
    source,
  };
}

export function lastingPreferences(
  search: Fields,
  ai: Fields,
  local: unknown,
  now: Date,
) {
  const snapshot = profileWishes(search, ai);
  if (snapshot.conflict) return { conflict: true };
  try {
    const history = preferenceHistory(
      search.personalPreferences,
      ai.zoekvoorkeuren_uit_gesprekken,
      local,
    );
    const events = [...history.values()];
    if (events.some((e) => Date.parse(e.receivedAt) > +now))
      return { conflict: true };
    const current = events.length ? activePreferences(events) : snapshot.values;
    if (
      events.length &&
      snapshot.values != null &&
      !isDeepStrictEqual(current, snapshot.values)
    )
      return { conflict: true };
    const wishes = rows(current).flatMap((p) => {
      const k = text(p.key);
      if (!Object.hasOwn(featureNames, k) || p.operation === "remove")
        return [];
      const event = events.find((e) => e.preferences.some((v) => v === p));
      const numeric =
        (k === "bedrooms" || k === "living_space") &&
        typeof p.value === "number" &&
        p.value > 0 &&
        p.value <= 2000
          ? p.value
          : undefined;
      return [
        {
          onderwerp: featureNames[k],
          richting:
            p.polarity === "avoid"
              ? "vermijden"
              : p.polarity === "want"
                ? "gewenst"
                : "controleren",
          waarde: numeric,
          explicieteEis: p.hardRequirement === true || undefined,
          datum: event ? localDay(new Date(event.receivedAt)) : undefined,
          bron: event?.source === "whatsapp" ? "WhatsApp" : "Mautic",
        },
      ];
    });
    return {
      conflict: false,
      values: wishes.slice(0, 10),
      financial: rows(current).some((p) => p.key === "budget_max"),
    };
  } catch {
    return { conflict: true };
  }
}

type Context = {
  now: Date;
  active: ReturnType<typeof currentSearch>;
  ai: Fields;
  motivation?: string | null;
  budget?: string | null;
  reason?: string | null;
  mail: ReturnType<typeof serviceMail>;
  wishes: ReturnType<typeof lastingPreferences>;
};
export function searchMemory({
  now,
  active,
  ai,
  motivation,
  budget,
  reason,
  mail,
  wishes,
}: Context) {
  const situation = obj(ai.situatie);
  const motive = [
    situation.motivatie_aankoop,
    situation.verhuisreden,
    situation.leefstijl_voorkeur,
    motivation,
    reason,
  ]
    .map(text)
    .join(" ");
  const motivationHints = [
    ...new Set(
      tags(motive).concat(
        /dichter bij|woon-werk|reistijd/i.test(motive) ? ["afstand"] : [],
      ),
    ),
  ].slice(0, 3);
  const reviewBudget = !!(
    wishes.financial ||
    text(budget) ||
    text(situation.budget_indicatie) ||
    /financiering|hypotheek|budget/i.test(motive)
  );
  const excluded = obj(ai.geo_voorkeuren).afwijzingen;
  const checks = {
    afgewezenGebiedenControleren:
      (Array.isArray(excluded) && excluded.length > 0) || undefined,
    verhuismotiefControleren: motivationHints.length
      ? motivationHints
      : undefined,
    budgetOpnieuwToetsen:
      reviewBudget ||
      (!!active && +now - +active.start >= 365 * DAY) ||
      undefined,
  };
  if (!active) return { checks, rejected: new Set<string>() };
  const { s, start, source } = active;
  const since = localDay(start);
  const older = new Date(+now - 90 * DAY);
  const rejected = new Set<string>(),
    addresses = new Map<string, { date: string; city: string } | null>();
  const seen = new Set<string>();
  let oldRejected = 0;
  for (const r of rows(s.results)) {
    const id = text(r.exchangeObjectId),
      at = Date.parse(text(r.dateSent));
    if (!id || !Number.isFinite(at) || at < +start || at > +now) continue;
    seen.add(id);
    if (r.isLiked !== false || rejected.has(id)) continue;
    rejected.add(id);
    if (at < +older) oldRejected++;
    const address = key(r.objectAddress);
    if (address)
      addresses.set(
        address,
        addresses.has(address)
          ? null
          : { date: localDay(new Date(at)), city: key(r.objectCity) },
      );
  }
  // Only topics, never copied notes, personal circumstances, budgets, or addresses.
  const issues = new Set<string>();
  for (const h of rows(ai.bekeken_woningen)) {
    const address = key(h.adres ?? h.address);
    const date = day(h.datum ?? h.datum_interesse);
    const match = addresses.get(address);
    const city = key(h.plaats ?? h.city);
    if (
      !address ||
      !match ||
      date < match.date ||
      (city && city !== match.city) ||
      !valid(date) ||
      date < since ||
      date > localDay(now)
    )
      continue;
    const response = [h.klant_reactie, h.reactie].map(text).join(" ");
    const negative =
      /\b(?:te klein|te groot|te duur|te weinig|te veel|ontbreekt|ongeschikt|afgewezen|geen interesse|valt af)\b/i.test(
        response,
      );
    for (const t of tags(text(h.reden) + " " + (negative ? response : "")))
      issues.add(t);
  }
  const past = new Map<string, string>();
  for (const m of [...mail].sort((a, b) => +b.at - +a.at)) {
    if (m.direction !== "ontvangen" || m.at < start || m.at > now) continue;
    for (const t of tags(m.text)) {
      if (past.has(t)) continue;
      past.set(
        t,
        m.at < older &&
          !/\b(?:geen|niet meer|laat maar|vervallen|hoeft niet)\b/i.test(
            m.text,
          ) &&
          /\b(?:zoek(?:en)?|wil(?:len)?|nodig|wens|vereist|belangrijk|moet|graag|eis)\b/i.test(
            m.text,
          )
          ? localDay(m.at)
          : "",
      );
    }
  }
  const prior = [...past]
    .filter(([t, d]) => d && !wishes.values?.some((w) => w.onderwerp === t))
    .slice(0, 3)
    .map(([onderwerp, datum]) => ({ onderwerp, datum }));
  const props = obj(source.properties ?? obj(s.criteria).properties);
  const count = (x: unknown) =>
    typeof x === "number" && x > 0 && x <= 2000 ? x : undefined;
  const long = +now - +start >= 365 * DAY;
  return {
    rejected,
    checks,
    summary: {
      sinds: since,
      minSlaapkamers: count(props.numOfBedroomsFrom),
      minWoonoppervlakte: count(props.livingSpaceFrom),
      verzonden: seen.size,
      afgewezen: rejected.size,
      ouderDan90DagenAfgewezen: oldRejected,
      afwijzingOnderwerpenControleren: [...issues].slice(0, 4),
      oudereMailOnderwerpenControleren: prior,
      langdurig: long,
    },
  };
}
export type SearchMemory = ReturnType<typeof searchMemory>;
