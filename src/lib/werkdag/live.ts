import { meters, minute, type StoreRow, type Track, type Visit } from "./core";

// Short display alias only. Never return project identifiers or any customer text.
export function dossierCode(id: string) {
  if (!id) return "";
  let value = 0;
  for (const c of id) value = (Math.imul(value, 31) + c.charCodeAt(0)) >>> 0;
  return value.toString(36).toUpperCase().padStart(5, "0").slice(-5);
}
type Mac = { work: string; project: string; at: number };
export function lastMac(data: StoreRow[], now: number, start: number) {
  const recent = data
    .filter((r) => r.kind === "mac")
    .map((r) => r.payload as Mac)
    .filter((e) => e.at <= now && e.at >= start && now - e.at < 6 * minute)
    .sort((a, b) => b.at - a.at);
  const first = recent[0];
  if (
    !first ||
    first.work === "Stop" ||
    recent.some((e) => e !== first && e.at === first.at)
  )
    return;
  return first;
}
function visitType(name: string) {
  const type = name.trim().toLowerCase();
  if (/^(2e |aankoop )?bezichtiging( \(planner\))?$/.test(type))
    return "viewing";
  if (type === "taxatie") return "valuation";
  if (type === "inspectie") return "inspection";
  if (type === "verkoopgesprek") return "sale";
  if (type === "overleg" || type === "vergadering") return "consult";
  if (type === "overdracht" || type === "passeren") return "delivery";
  return "meeting";
}

// Never send event descriptions, names, locations or identifiers for future visits.
export function nextSlot(
  rows: { agbegin: Date | null; agend: Date | null; agtype: string | null }[],
  now: number,
) {
  const slots = rows
    .flatMap(({ agbegin, agend, agtype }) => {
      const name = agtype?.trim() || "";
      if (
        !agbegin ||
        !agend ||
        !(+agbegin > now && +agend > +agbegin) ||
        /^(ter\s*info|bezichtigingsblok|blokkade|geblokkeerd|vakantie|verlof|privé|afwezig|pauze)/i.test(
          name,
        )
      )
        return [];
      return [{ start: +agbegin, kind: visitType(name) }];
    })
    .sort((a, b) => a.start - b.start);
  const first = slots[0];
  if (!first) return null;
  return first.start === slots[1]?.start
    ? { start: first.start, kind: "multiple" }
    : first;
}

type Pulse = { active: string; at: number; since?: number };
export function callStart(recent: Pulse | undefined, current: Pulse) {
  if (!current.active) return 0;
  if (
    !recent ||
    recent.active !== current.active ||
    recent.at >= current.at ||
    current.at - recent.at >= 15000
  )
    return current.at;
  return recent.since && recent.since > 0 && recent.since <= recent.at
    ? recent.since
    : recent.at;
}

// A viewing without a house number still counts for ambiguity and schedule.
// Never use the general planner block as an individual appointment.
export function currentAppointments(visits: Visit[], now: number) {
  return visits.filter(
    (v) =>
      (v.external ||
        /^(2e |aankoop )?bezichtiging( \(planner\))?$/i.test(v.name)) &&
      v.start <= now &&
      now < v.end,
  );
}
export function snapshot(
  now: number,
  track: Track,
  visits: Visit[],
  data: StoreRow[],
  focus: number,
  projectType?: string,
) {
  const last = track.points.at(-1);
  const fix =
    last && now >= last.t && now - last.t < 2 * minute && last.accuracy <= 60
      ? last
      : undefined;
  const moving =
    fix &&
    track.points.slice(-30).some((p) => {
      const dt = fix.t - p.t;
      if (p.accuracy > 60 || dt < 5000 || dt > 90000) return false;
      const d = meters(fix, p);
      return d >= Math.max(100, dt * 0.0025) && d <= dt * 0.06;
    });
  const active = currentAppointments(visits, now);
  const near = active.filter((v) => v.pin && fix && meters(v.pin, fix) < 100);
  const planned = active.filter((v) => !v.pin || !fix);
  const pbx = data.find((r) => r.kind === "pbx")?.payload as
    (Pulse & { until: number }) | undefined;
  const fresh = pbx && Math.abs(now - pbx.at) < 15000 ? pbx : undefined;
  const mac = lastMac(data, now, track.start);
  const focusUntil =
    fresh && focus > now && fresh.until >= focus - 1000
      ? Math.min(focus, fresh.until)
      : 0;
  const alerts = data.filter(
    (r) =>
      r.kind === "alert" && (r.payload as { seen: boolean }).seen === false,
  ).length;
  function view(mode: string, kind = "", code = "", until = 0, ttl = 150000) {
    return {
      at: now,
      mode,
      kind,
      code,
      until,
      alerts,
      validUntil: Math.min(track.limit, now + ttl, until || Infinity),
    };
  }
  if (fresh?.active) {
    const since =
      fresh.since && fresh.since <= fresh.at && fresh.since > 0
        ? fresh.since
        : fresh.at;
    return {
      ...view("call", "", "", 0, 30000),
      since: Math.min(now, Math.max(track.start, since)),
    };
  }
  if (moving && near.length !== 1) return view("travel", "", "", 0, 90000);
  if (near.length === 1)
    return view("appointment", visitType(near[0].name), "", near[0].end);
  const kind =
    projectType === "TAXATIE"
      ? "valuation"
      : projectType === "AANKOOP"
        ? "purchase"
        : projectType === "VERKOOP"
          ? "sales"
          : mac?.work === "Taxatie"
            ? "valuation"
            : "";
  const code = projectType && mac?.project ? dossierCode(mac.project) : "";
  if (mac && (code || kind)) {
    const result = view(focusUntil ? "focus" : "desk", kind, code, focusUntil);
    result.validUntil = Math.min(result.validUntil, mac.at + 6 * minute);
    return result;
  }
  if (focusUntil) return view("focus", "", "", focusUntil);
  if (!near.length && planned.length === 1 && active.length === 1)
    return view("plan", visitType(planned[0].name), "", planned[0].end);
  return view("work");
}

type Viewer = {
  contactNaam: string | null;
  mauticContactId: number | null;
  enrichmentStatus: string | null;
  lead: { naam: string; mauticContactId: string | null } | null;
  project: {
    type: string;
    mauticContactId: number | null;
    contacts: { mauticContactId: number }[];
  } | null;
  appointmentConfirmations: {
    status: string;
    mauticContactId: number | null;
  }[];
};
export function viewerName(row: Viewer | null, restricted: boolean) {
  if (
    !row ||
    restricted ||
    !row.mauticContactId ||
    ![null, "ok", "no_project", "partial"].includes(row.enrichmentStatus)
  )
    return null;
  const id = row.mauticContactId;
  if (
    row.project?.type === "VERKOOP" &&
    (row.project.mauticContactId === id ||
      row.project.contacts.some((c) => c.mauticContactId === id))
  )
    return null;
  if (
    row.appointmentConfirmations.some(
      (c) =>
        ["cancel_requested", "cancelled"].includes(c.status) ||
        (c.mauticContactId && c.mauticContactId !== id),
    )
  )
    return null;
  if (row.lead?.mauticContactId && row.lead.mauticContactId !== String(id))
    return null;
  const name = (
    row.contactNaam?.trim() ||
    (row.lead?.mauticContactId === String(id) ? row.lead.naam.trim() : "")
  )
    .normalize("NFC")
    .replace(/ +/g, " ");
  if (
    !/^[\p{L}\p{M} ’'\-.]{2,72}$/u.test(name) ||
    !/\p{L}/u.test(name) ||
    /^(onbekend|naamloos|geen naam|n\.v\.t\.?|unknown|null|undefined|bezichtiging|kijker|relatie)$/i.test(
      name,
    )
  )
    return null;
  return name;
}
