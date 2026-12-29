import { isDeepStrictEqual } from "node:util";
import type { OfficeChange } from "@prisma/client";
import { digest, emailDigest, DAY } from "./moveRules";
import { tags as topics } from "../profile/searchMemory";
import { localDay } from "./time";
import { preferenceHistory, readProfile } from "../profile/preserve";
import { profileWishes, searchReplySignal } from "../profile/searchFeedback";
import { activePreferences, type Preference } from "../whatsappPreferences";

export const prefix = "profile_review:search:v1:";
export const windowMs = 14 * DAY;
export const words = (s: string) =>
  s.toLowerCase().match(/[\p{L}\d€]+(?:[.’'-][\p{L}\d]+)*/gu) ?? [];
export function distance(a: string[], b: string[]) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(
        above + 1,
        row[j - 1] + 1,
        last + Number(a[i - 1] !== b[j - 1]),
      );
      last = above;
    }
  }
  return row[b.length];
}
export const examples = (s: string) =>
  /\b(?:voorbeelden?|voorbeeld|[a-z]*woningen? die|wat (?:u |je )?(?:wel|juist|minder)|(?:wel|niet|juist|u) aansprak|verschil maakte)\b/i.test(
    s,
  );
function parts(text: string) {
  const p = text.trim().split(/\n\s*\n/);
  const intro =
    /^(?:geachte|beste|dag|hoi|hallo|hi|goedemorgen|goedemiddag|goedenavond)\b/i.test(
      p[0],
    ) && p.length > 1
      ? p.shift()
      : "";
  const end =
    /^(?:met |groet|hartelijke groet|kind regards|melvin)/i.test(p.at(-1)!) &&
    p.length > 1
      ? p.pop()
      : "";
  const body = p.join(" ");
  return {
    intro,
    end,
    body,
    informal: /\b(je|jouw?|jij|jullie)\b/i.test(body),
    question:
      body
        .match(/[^.!?]+\?/g)
        ?.join(" ")
        .trim() || "",
  };
}
export function edit(a: string, b: string) {
  const x = words(a),
    y = words(b),
    changes = distance(x, y);
  const percent =
    Math.round((1000 * changes) / Math.max(1, x.length, y.length)) / 10;
  const from = parts(a),
    to = parts(b);
  const tags: string[] = [];
  if (a !== b) {
    if (!changes) tags.push("Opmaak, hoofdletters of leestekens");
    else {
      if (from.intro !== to.intro) tags.push("Aanhef");
      if (from.end !== to.end) tags.push("Afsluiting");
      if (from.informal !== to.informal)
        tags.push(to.informal ? "Naar je/jij" : "Je/jij vervalt");
      if (from.question !== to.question) tags.push("Vraag gewijzigd");
      if (!examples(from.body) && examples(to.body))
        tags.push("Voorbeelden toegevoegd");
      if (
        !tags.length ||
        words(from.body.replace(/[^.!?]+\?/g, "")).join(" ") !==
          words(to.body.replace(/[^.!?]+\?/g, "")).join(" ")
      )
        tags.push("Overige tekst");
    }
  }
  return { percent, changes, tags, exact: a === b };
}

type Log = Pick<OfficeChange, "id" | "action" | "actor" | "changes">;
export function revisions(log: Log[], final: string, assisted: Set<number>) {
  const updates = log.flatMap((l) => {
    const body = (l.changes as { body?: { van?: string; naar?: string } })
      ?.body;
    if (!body || typeof body.naar !== "string" || body.van === body.naar)
      return [];
    return [{ ...l, from: body.van, to: body.naar }];
  });
  const initial = updates[0]?.action === "aangemaakt" ? updates[0].to : null;
  const steps = updates
    .filter((u) => typeof u.from === "string")
    .map((u) => ({
      by:
        u.actor === "Codex op aanwijzing" || assisted.has(u.id)
          ? "Codex op aanwijzing"
          : u.action === "herzien"
            ? "Herbeoordeling"
            : u.action.startsWith("goedgekeurd")
              ? "Bij akkoord"
              : u.action === "bewaren"
                ? "Kantooraccount"
                : "Overig",
      ...edit(u.from!, u.to),
    }));
  return { initial, steps, net: initial ? edit(initial, final) : null };
}
export function week(d: Date) {
  const offset = (new Date(localDay(d)).getUTCDay() + 6) % 7;
  return localDay(d, -offset);
}

type Profile = {
  id: number;
  email: string | null;
  realworksSystemId: string | null;
  zoekerData: string | null;
  aiProfile: string | null;
  aiBudgetIndication?: string | null;
  aiLifestylePreference?: string | null;
  aiHousingMotivation: string | null;
};
export type Reply = {
  id: string;
  at: number;
  text: string;
  channel: "E-mail" | "WhatsApp";
};
export type Baseline = {
  identity: string;
  active: string[];
  context: string;
  topics: string[];
  events: string[];
};
const fingerprint = (p: Preference) =>
  digest([
    p.key,
    p.value ?? p.label,
    p.polarity || "want",
    !!p.hardRequirement,
  ]);
export function snapshot(c: Profile) {
  const s = readProfile(c.zoekerData),
    ai = readProfile(c.aiProfile);
  const wishes = profileWishes(s, ai);
  const events = [
    ...preferenceHistory(
      s.personalPreferences,
      ai.zoekvoorkeuren_uit_gesprekken,
    ).values(),
  ];
  const active = wishes.values ?? activePreferences(events);
  if (
    wishes.conflict ||
    (events.length > 0 &&
      !isDeepStrictEqual(active, activePreferences(events))) ||
    !Array.isArray(active) ||
    active.some((p) => !p?.key)
  )
    throw Error("Controleer woonwensen");
  const context = [
    ai.situatie,
    ai.buurt_wensen,
    ai.geo_voorkeuren,
    c.aiHousingMotivation,
    c.aiBudgetIndication,
    c.aiLifestylePreference,
  ];
  const base: Baseline = {
    identity: digest([c.id, c.realworksSystemId, emailDigest(c.email || "")]),
    active: active.map(fingerprint).sort(),
    context: digest(context),
    topics: topics(
      JSON.stringify([...context, ...active.map((p) => p.label)]),
    ).map((t) => digest(t)),
    events: events.map((e) => digest(e.messageId)),
  };
  return { base, events };
}
export function outcome(
  before: Baseline | null,
  current: ReturnType<typeof snapshot>,
  sent: number,
  replies: Reply[],
) {
  const { base, events } = current;
  if (before && before.identity !== base.identity)
    throw Error("Relatie gewijzigd");
  const added = before
    ? base.active.filter((v) => !before.active.includes(v))
    : [];
  const linked = new Set<string>();
  if (before)
    for (const e of events) {
      const at = Date.parse(e.receivedAt);
      if (
        at <= sent ||
        at > sent + windowMs ||
        before.events.includes(digest(e.messageId))
      )
        continue;
      if (
        !replies.some(
          (r) =>
            r.id === e.messageId &&
            Math.abs(r.at - at) < 60000 &&
            (r.channel === "WhatsApp"
              ? /^whatsapp/i.test(e.source)
              : /^(mail|email|e-mail)/i.test(e.source)),
        )
      )
        continue;
      for (const p of e.preferences) {
        const value = fingerprint(p);
        if (p.operation !== "remove" && added.includes(value))
          linked.add(value);
      }
    }
  const sorted = replies
      .filter((r) => r.at > sent && r.at <= sent + windowMs)
      .sort((a, b) => a.at - b.at),
    first = sorted.at(0);
  return {
    topics: topics(sorted.map((r) => r.text).join(" ")),
    overlap: before
      ? topics(sorted.map((r) => r.text).join(" ")).filter(
          (t) =>
            !before.topics.includes(digest(t)) &&
            base.topics.includes(digest(t)),
        )
      : [],
    baseline: !!before,
    changed:
      !!before &&
      (digest(base.active) !== digest(before.active) ||
        before.context !== base.context),
    newWishes: added.length,
    linked: linked.size,
    signal: first ? searchReplySignal(sorted.at(-1)!.text) : null,
    minutes: first
      ? Math.ceil((first.at - sent) / 60000) +
        Number(first.channel === "E-mail")
      : null,
    response: first?.channel ?? null,
  };
}
