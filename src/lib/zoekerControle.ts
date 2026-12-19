export const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
export const rows = (v: unknown) => (Array.isArray(v) ? v.map(record) : []);
export const text = (v: unknown) =>
  typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
const kinds: Record<string, string> = {
  WOONHUIS: "Woonhuis",
  APARTMENT: "Appartement",
  WOONHUIS_APARTMENT: "Woonhuis of appartement",
  BOUWGROND: "Bouwgrond",
  OVERIG_OG: "Overig vastgoed",
  NEW_BUILD: "Nieuwbouw",
  EXISTING_BUILD: "Bestaande bouw",
  EXISTING_AND_NEW_BUILD: "Bestaande bouw of nieuwbouw",
};
const labels: Record<string, string> = {
  OUTDOOR_SPACE: "Buitenruimte",
  HOUSE_TYPE: "Type woonhuis",
  APPARTEMENT_TYPE: "Type appartement",
  LIFT: "Lift",
  BEDROOM_GROUND: "Slaapkamer op begane grond",
  BATH_GROUND: "Badkamer op begane grond",
  OBJECT_TYPE: "Woningtype",
  GARAGE_PARKING_STORAGE: "Parkeren of bergruimte",
  CONSTRUCTION_YEAR: "Bouwjaar",
  MAINTENANCE_LEVEL_OUTSIDE: "Onderhoud buiten",
  MAINTENANCE_LEVEL_INSIDE: "Onderhoud binnen",
  OUTDOOR_LIGGINGS: "Ligging buitenruimte",
  SUITABLE_FOR_ELDERLY: "Geschiktheid voor senioren",
  GROUND_OWNERSHIP_STATUS_TYPES: "Grondpositie",
  PERMANENTLY_LIVED: "Permanente bewoning",
};
export function locaties(input: unknown) {
  return [
    ...new Set(
      rows(record(input).edges)
        .map((x) => text(x.displayName))
        .filter(Boolean),
    ),
  ];
}
export function regels(raw: unknown) {
  const o = record(raw),
    p = record(o.properties);
  const minimum = (n: unknown, unit: string) =>
    Number(n) > 0
      ? "Vanaf " + Number(n).toLocaleString("nl-NL") + " " + unit
      : "";
  const values: Record<string, string> = {
    LOCATION: locaties(o.locationFilters).length ? "Zoekgebied op kaart" : "",
    PRICE:
      record(o.price).min != null || record(o.price).max != null
        ? "Budget op kaart"
        : "",
    OBJECT_KIND: kinds[text(o.objectKind)],
    BUILD_TYPE: kinds[text(o.constructionType)],
    ROOMS_BEDROOM_COUNT: minimum(p.numOfBedroomsFrom, "slaapkamers"),
    ROOMS_ALL_COUNT: minimum(p.numOfRoomsFrom, "kamers"),
    SIZE_LIVING_AREA: minimum(p.livingSpaceFrom, "m² woonruimte"),
    SIZE_PLOT_AREA: minimum(p.plotAreaFrom, "m² perceel"),
  };
  const eisen: string[] = [],
    wensen: string[] = [];
  for (const r of rows(o.hardSoftCriteria)) {
    const name = text(r.criteriaName);
    const label =
      values[name] || (labels[name] ? labels[name] + " · zie Realworks" : "");
    if (typeof label !== "string" || !label) continue;
    if (r.criteriaType === "HARD") eisen.push(label);
    if (r.criteriaType === "SOFT") wensen.push(label);
  }
  return { eisen: [...new Set(eisen)], wensen: [...new Set(wensen)] };
}
export function controle(
  s: { lastSyncedAt: Date; mauticContactId: number | null; searcherId: string },
  known: string[] | null,
  now: number,
) {
  const issues: string[] = [];
  if (!s.mauticContactId) issues.push("Geen gekoppelde contactkaart");
  if (now - s.lastSyncedAt.getTime() > 86400000)
    issues.push("Meer dan 24 uur oud");
  if (known && !known.includes(s.searcherId))
    issues.push("Ontbreekt in laatste ronde");
  return issues;
}
export function koppelControle(
  raw: unknown,
  kaart: {
    realworksCode: string | null;
    realworksSystemId: string | null;
  } | null,
) {
  if (!kaart) return "Mautic onbereikbaar of kaart ontbreekt";
  const klanten = rows(record(raw).clients);
  const klant = klanten[0];
  if (
    klanten.length !== 1 ||
    !text(klant.id) ||
    !text(klant.code) ||
    !kaart.realworksCode ||
    !kaart.realworksSystemId
  )
    return "Relatienummers onvolledig";
  if (
    text(klant.id) !== kaart.realworksSystemId ||
    text(klant.code) !== kaart.realworksCode
  )
    return "Relatienummers wijken af";
  return null;
}
export function checkProfiel(
  data: string | null,
  s: { searcherId: string; status: string | null; type: string | null },
  ids: string[],
) {
  const profiel = record(JSON.parse(data || "{}"));
  const jobs = rows(record(profiel.realworks).searchers).filter(
    (x) => text(x.searcherId) === s.searcherId,
  );
  const match = jobs[0];
  const resultaten = rows(match?.results).map((x) => text(x.exchangeObjectId));
  const set = new Set(resultaten);
  if (
    jobs.length !== 1 ||
    match.status !== s.status ||
    match.type !== s.type ||
    resultaten.length !== ids.length ||
    set.size !== ids.length ||
    !ids.every((id) => set.has(id))
  )
    return null;
  return rows(profiel.activePersonalPreferences)
    .map((x) =>
      text(x.label)
        ? text(x.label) + (x.hardRequirement === true ? " (eis)" : "")
        : "",
    )
    .filter(Boolean);
}
