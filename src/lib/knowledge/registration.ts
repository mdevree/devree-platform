import { normalizeText, sanitizeForExternal, slugify } from "./sanitize";
import { createHash } from "node:crypto";

export const sections = [
  "Indeling",
  "Lokale marktomstandigheden",
  "Objectomschrijving",
  "Omgeving bebouwing",
  "Omgeving bereikbaarheid",
  "Omgeving locatie",
  "Omgeving voorzieningen",
  "SWOT Bedreigingen",
  "SWOT Kansen",
  "SWOT Sterkte",
  "SWOT Zwakte",
  "Waardering motivatie",
];
export type Report = {
  page: string;
  modified: string;
  code: string;
  dossier: string;
  inspection: string;
  address: string;
  postcode: string;
  validation: string;
  year: number | null;
  kind: string | null;
  fields: Record<string, string>;
};
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const compact = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/ ,/g, ",")
    .replace(/\b(\d{4}) ([a-z]{2})\b/g, "$1$2");
export const localDay = (d: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(d);
export const sender = '"nwwi" <noreply@mailing.nwwi.nl>';
export const prefix = "Melding taxatierapport ondertekend - ";
export const origin = "notion-nwwi-v1";
export function addressOf(r: Report) {
  const parts =
    /^(.+?)\s+(\d+)(?:\s*([a-z0-9-]+))?, (\d{4}[a-z]{2}) (.+)$/.exec(
      compact(r.address),
    );
  if (!parts || compact(r.postcode) !== parts[4]) return null;
  const stem = parts[4] + parts[2] + (parts[3] || "");
  if (
    !/^[WI][0-9]{4}[A-Z]{2}[0-9]+[a-zA-Z0-9-]*_[0-9]+$/.test(r.dossier) ||
    r.dossier.slice(1).split("_")[0].toLowerCase() !== stem
  )
    return null;
  return { city: parts[5].toUpperCase(), zip: parts[4].toUpperCase() };
}

type Archive = {
  matchStatus: string;
  matchScore: number | null;
  archiveStatus: string;
  fromEmail: string | null;
  subject: string | null;
  receivedAt: Date | null;
  rawPayload: unknown;
  projectId: string | null;
};
export function registered(r: Report, m: Archive) {
  if (
    !/^\d{14}$/.test(r.validation) ||
    !m.projectId ||
    m.matchStatus !== "matched" ||
    m.matchScore !== 100 ||
    m.archiveStatus !== "archived" ||
    m.fromEmail !== sender ||
    !m.receivedAt ||
    m.receivedAt.getTime() > Date.now() ||
    localDay(m.receivedAt) < r.inspection
  )
    return false;
  const start = prefix + r.validation + " - ";
  if (
    !m.subject?.startsWith(start) ||
    compact(m.subject.slice(start.length).split(" - ")[0]) !==
      compact(r.address)
  )
    return false;
  const html = (m.rawPayload as { textHtml?: string } | null)?.textHtml;
  if (typeof html !== "string") return false;
  const body = compact(normalizeText(html));
  const ids = [
    ...body.matchAll(/onder nummer (\d+) bij het nwwi geregistreerd/g),
  ];
  return (
    ids.length === 1 &&
    ids[0][1] === r.validation &&
    body.includes(
      "het rapport, " +
        compact(r.address) +
        " is door u gereedgemeld en digitaal ondertekend",
    )
  );
}
export function complete(r: Report) {
  return (
    /^[a-f0-9]{32}$/.test(r.page) &&
    /^T[1-9]\d{5}$/.test(r.code) &&
    /^\d{14}$/.test(r.validation) &&
    /^\d{4}-\d\d-\d\d$/.test(r.inspection) &&
    r.inspection >= "2026-09-01" &&
    r.inspection <= localDay(new Date()) &&
    sections.every(
      (k) =>
        typeof r.fields[k] === "string" &&
        normalizeText(r.fields[k]).length > 0 &&
        r.fields[k].length < 2000,
    )
  );
}
export function chunks(r: Report) {
  return sections.map((section, position) => {
    const content = normalizeText(r.fields[section]);
    return {
      section,
      position,
      fieldKey: slugify(section),
      content,
      contentHash: hash(content),
      sanitizedContent: sanitizeForExternal(content),
    };
  });
}
