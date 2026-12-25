const states = {
  waiting: "Woonwensen toegezegd · ontvangst nog te controleren",
  verify_reply: "Nieuw bericht · controleer de woonwensen",
  received: "Woonwensen ontvangen · controleer inschrijving",
  registered: "Nieuwe inschrijving actief in Realworks",
  active_review: "Al actief in Realworks · controleer de woonwensen",
  verify_registration: "Controleer de inschrijving in Realworks",
  restriction: "Controleer het contactverzoek vóór opvolging",
  recheck: "Later gesprek · controleer de afspraak",
};
type State = keyof typeof states;
type Flag = number | bigint;
export type SearchEvidence = {
  call_ref: string;
  project_id: string | null;
  happened: Date;
  latest: Date;
  checked_at: Date | null;
  stage: string;
  received_via: string | null;
  relaxed: Flag;
  same_area: Flag;
  priority_promise: Flag;
  similar: Flag;
};
const day = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam",
  day: "numeric",
  month: "short",
});
export type Progress = {
  title: string;
  description: string;
  when: string;
  preference: string | null;
  priority: string | null;
  similar: string | null;
  lines: string[];
};
export function searchProgress(
  row: SearchEvidence,
  ring?: { id: string; project: string | null },
): Progress | null {
  if (
    !Object.hasOwn(states, row.stage) ||
    !(row.happened instanceof Date) ||
    !Number.isFinite(+row.happened)
  )
    return null;
  if (ring && (ring.id !== row.call_ref || row.project_id !== ring.project))
    return null;
  const state = row.stage as State;
  if ((state === "registered" || state === "active_review") && !row.checked_at)
    return null;
  if (
    state === "received" &&
    (!["mail", "whatsapp"].includes(row.received_via ?? "") ||
      !row.latest ||
      +row.latest <= +row.happened)
  )
    return null;
  const when = day.format(row.happened),
    title = states[state];
  const description = {
    waiting:
      "Afgesproken dat de klant de woonwensen stuurt. Kantoor verzorgt daarna de inschrijving.",
    verify_reply:
      "Controleer het bericht van " +
      day.format(row.latest) +
      " vóór je de klant opnieuw om informatie vraagt.",
    received:
      "Op " +
      day.format(row.latest) +
      " via " +
      (row.received_via === "whatsapp" ? "WhatsApp" : "e-mail") +
      ". Kantoor is aan zet. Controleer de wensen en de registratie vóór invoer.",
    registered:
      "Actieve zoekopdracht bevestigd bij de synchronisatie van " +
      (row.checked_at ? day.format(row.checked_at) : "") +
      ".",
    active_review:
      "Controleer of de meest recente woonwensen in de bestaande zoekopdracht staan.",
    verify_registration:
      "De bestaande zoekopdracht is niet eenduidig bevestigd. Controleer status en klantkoppeling vóór invoer.",
    restriction:
      "Controleer de contactbeperkingen en de laatste instructie van de klant.",
    recheck:
      "Neem de uitkomst van het nieuwere gesprek mee voordat je verdergaat.",
  }[state];
  const historical =
    state === "recheck" || state === "restriction" || state === "verify_reply";
  const relaxed = Number(row.relaxed) === 1,
    area = Number(row.same_area) === 1;
  const preference = historical
    ? null
    : relaxed && area
      ? "Zoekt zonder haast in dezelfde omgeving."
      : relaxed
        ? "Zoekt zonder haast."
        : area
          ? "Zoekt in dezelfde omgeving."
          : null;
  const priority =
    !historical && Number(row.priority_promise) === 1
      ? "Als eerste informeren als de verkoop niet doorgaat. Controleer eerst bij welke woning dit is toegezegd."
      : null;
  const similar =
    !historical && Number(row.similar) === 1
      ? "Toezegging om contact op te nemen bij vergelijkbaar aanbod."
      : null;
  const lines = [title];
  if (preference && state === "waiting") lines.push(preference);
  if (priority)
    lines.push("Bij afketsen als eerste informeren. Controleer de woning.");
  else if (similar) lines.push("Contact toegezegd bij vergelijkbaar aanbod.");
  return { title, description, when, preference, priority, similar, lines };
}
