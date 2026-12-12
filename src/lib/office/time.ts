// Civil times at the office. Reject non-existent or ambiguous clock times.
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export function localStamp(instant: Date) {
  return clock.format(instant).replace(" ", "T");
}
export function localInstant(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(value)) return null;
  const n = Date.parse(value + "Z");
  if (!Number.isFinite(n)) return null;
  const matches = [1, 2]
    .map((offset) => new Date(n - offset * 3600000))
    .filter((d) => localStamp(d) === value);
  return matches.length === 1 ? matches[0] : null;
}
export function localDay(now: Date, days = 0) {
  const origin = Date.parse(localStamp(now).slice(0, 10) + "T12:00Z");
  return new Date(origin + days * 86400000).toISOString().slice(0, 10);
}
export function midnight(now: Date, days = 0) {
  return localInstant(localDay(now, days) + "T00:00")!;
}
