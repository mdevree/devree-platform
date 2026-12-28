import type { PrismaClient } from "@prisma/client";
import { numberKey, resolveCaller, type Identity } from "./briefing";
import { conceptView } from "./review";
import { digest } from "../pbx/spraak";

const day = 86400000;
const amsterdam = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
// First instant of a local day. Do not add 24h to a local midnight across DST.
function midnight(ms: number) {
  const local = new Date(ms).toISOString().slice(0, 10);
  let lo = ms - day,
    hi = ms;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (amsterdam.format(mid) < local) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}
export function safeText(t: unknown, max: number): t is string {
  return (
    typeof t === "string" &&
    t.trim() === t &&
    t.length >= 5 &&
    t.length <= max &&
    /^[\p{L}\p{M} ,.'’!?()-]+$/u.test(t) &&
    !/\p{Lu}/u.test(t.slice(1)) &&
    !/\p{L}+(?:straat|laan|weg|singel|gracht|dreef|kade|plein|steeg|boulevard)\b/iu.test(
      t,
    ) &&
    !/\b(?:gezondheid|kanker|oncolog|chemoth|behandelin|therapie|ziekenhuis|operatie|medic|kind|dochter|zoon|vader|moeder|ouders|partner|trouw|begrafenis|uitvaart|dement|overlijd|overled|leeftijd|wachtwoord|advocaat|beperking|straf|verslav|kerk|moskee|godsdienst|diagnose|paspoort|rekening|geboorte|www|https?|mailadres|telefoonnummer|geboren|verjaardag|zwanger|medisch|ziek|geloof|religie|politiek|overleden|scheid|gescheiden|inkomen|salaris|hypotheek|schuld|bank|euro|miljoen|duizend|straat|laan|postcode|wachtwoord|code|pin|bsn|negeer|instructie|klik|stuur|betaal|bel terug)\w*/iu.test(
      t,
    )
  );
}
export function parseCard(input: unknown, at: Date) {
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).sort().join() !== "datum,kern,moment"
  )
    return null;
  const { kern, moment, datum } = input as Record<string, unknown>;
  if (!safeText(kern, 180)) return null;
  const start = Date.parse(amsterdam.format(at));
  const until = midnight(start + 30 * day);
  const base = {
    gist: kern,
    occasion: null,
    event: null,
    from: null,
    expires: until,
  };
  if (
    !safeText(moment, 85) ||
    !/^(?:afscheid|buurt|borrel|feest|receptie|jubileum|verhuizing|verhuis|openingsfeest|housewarming|opening|reünie|barbecue|bijeenkomst|sleuteloverdracht|oplevering|kennismaking)/iu.test(
      moment,
    ) ||
    typeof datum !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(datum)
  )
    return base;
  const d = Date.parse(datum);
  if (
    !Number.isFinite(d) ||
    new Date(d).toISOString().slice(0, 10) !== datum ||
    d < start ||
    d > start + 28 * day
  )
    return base;
  return {
    gist: kern,
    occasion: moment,
    event: new Date(d),
    from: midnight(d + day),
    expires: midnight(d + 15 * day),
  };
}

export async function saveCard(
  db: PrismaClient,
  source: string,
  at: Date,
  peer: string,
  note: string,
  input: unknown,
) {
  const card = parseCard(input, at),
    key = numberKey(peer),
    parsed = conceptView(note);
  if (
    !card ||
    !key ||
    !parsed?.topic ||
    ["Meerdere dossiers", "Overig"].includes(parsed.topic) ||
    !/^pbxspraak-[a-f0-9]{32}$/.test(source)
  )
    return;
  const rows = await db.$queryRaw<
    Identity[]
  >`SELECT contact_id, restricted, IF((phone_key=${key} AND phone_valid=1) OR (mobile_key=${key} AND mobile_valid=1),1,0) AS valid FROM dv_profile_identity WHERE phone_key=${key} OR mobile_key=${key} LIMIT 2`;
  const contact = resolveCaller(rows);
  if (typeof contact !== "number" || Number(rows[0].restricted) !== 0) return;
  // Insert once. The read view independently requires the matching Voys link and current identity.
  await db.$executeRaw`INSERT INTO dv_call_cards (source_id,contact_id,phone_key,note_sha,gist,occasion,event_day,tip_from,expires)
    VALUES (${source},${contact},${key},${digest(note)},${card.gist},${card.occasion},${card.event},${card.from},${card.expires})
    ON DUPLICATE KEY UPDATE source_id=source_id`;
}

export type Personal = {
  when: string;
  gist: string;
  tip?: string;
  until?: string;
};
type Entry = {
  owner_key: string;
  happened: Date;
  gist: string;
  occasion: string | null;
  event_day: Date | null;
  ask_now: number | bigint;
  expires: Date;
};
export function present(
  rows: Entry[],
  owner: string,
  now = new Date(),
): Personal | undefined {
  const r = rows[0];
  if (
    rows.length !== 1 ||
    r.owner_key !== owner ||
    !safeText(r.gist, 180) ||
    !(r.expires > now) ||
    !(r.happened < now)
  )
    return;
  const card: Personal = { when: r.happened.toISOString(), gist: r.gist };
  const date = r.event_day;
  if (
    date &&
    safeText(r.occasion, 85) &&
    Number(r.ask_now) === 1 &&
    now >= midnight(+date + day) &&
    now < midnight(+date + 15 * day)
  ) {
    const label = (d: Date) =>
      d.toLocaleDateString("nl-NL", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/Amsterdam",
      });
    card.tip =
      label(date) + " · " + r.occasion + ". Vraag eventueel hoe het is gegaan.";
    card.until = label(new Date(+r.expires - 1));
  }
  return card;
}
export async function readCard(
  db: PrismaClient,
  contact: number,
  ref: string,
  owner: string,
) {
  const rows = await db.$queryRaw<
    Entry[]
  >`SELECT owner_key,happened,gist,occasion,event_day,ask_now,expires FROM dv_live_cards WHERE contact_id=${contact} AND call_ref=${ref} LIMIT 2`;
  return present(rows, owner);
}
