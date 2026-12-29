import { searchMailReadings } from "./searchMailMetrics";
import { prisma } from "../prisma";
import { primarySearch, type Measurement } from "./searchEvaluation";
import { prefix, revisions, week, examples, windowMs } from "./searchMetrics";
import { midnight } from "./time";
import { checkPrefix } from "./searchCheck";

export async function searchReport(ownerId: string, now = new Date()) {
  const where = {
    ...primarySearch,
    ownerId,
    updatedAt: { gte: midnight(now, -83) },
  };
  const [rows, assisted] = await Promise.all([
    prisma.officeReview.findMany({
      where,
      select: {
        id: true,
        title: true,
        contactId: true,
        sourceKey: true,
        body: true,
        state: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.appSetting.findUnique({ where: { key: prefix + "assisted" } }),
  ]);
  const ids = rows.map((r) => r.id);
  const [changes, readings] = await Promise.all([
    prisma.officeChange.findMany({
      where: { domain: "opvolging", recordId: { in: ids } },
      select: {
        id: true,
        recordId: true,
        changes: true,
        actor: true,
        action: true,
        source: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.appSetting.findMany({
      where: {
        key: { in: ids.flatMap((id) => [prefix + id, prefix + "retry:" + id]) },
      },
    }),
  ]);
  const byId = new Map<string, typeof changes>();
  for (const change of changes) {
    if (!byId.has(change.recordId)) byId.set(change.recordId, []);
    byId.get(change.recordId)!.push(change);
  }
  const corrections = new Set<number>(
    Array.isArray(assisted?.value)
      ? assisted.value.filter((v): v is number => typeof v === "number")
      : [],
  );
  const values = new Map(readings.map((r) => [r.key, r.value as Measurement]));
  const mailById = await searchMailReadings(
    rows
      .filter((r) => r.state === "verzonden" && r.title.endsWith(" · E-mail"))
      .map((r) => ({
        id: r.id,
        contactId: r.contactId,
        updatedAt: r.updatedAt,
        proof:
          byId
            .get(r.id)
            ?.filter(
              (c) =>
                c.action === "verzonden" &&
                c.source === "Mautic/21/" + r.contactId,
            ).length === 1,
      })),
  );
  const sent = rows
    .filter((r) => r.state === "verzonden")
    .map((r) => {
      const result = values.get(prefix + r.id);
      const m = result?.sent === +r.updatedAt ? result : undefined;
      const check = r.sourceKey.startsWith(checkPrefix);
      return {
        ...r,
        mail: mailById.get(r.id),
        ...revisions(byId.get(r.id) ?? [], r.body, corrections),
        m,
        check,
        example: examples(r.body),
        week: week(r.updatedAt),
        elapsed: +now >= +r.updatedAt + windowMs,
        ready: !!m && m.checked >= +r.updatedAt + windowMs,
        stale:
          !m ||
          values.has(prefix + "retry:" + r.id) ||
          (!m.complete && +now - m.checked > 26 * 3600000),
      };
    });
  const count = (...states: string[]) =>
    rows.filter((r) => states.includes(r.state)).length;
  return {
    sent,
    skipped: count("overgeslagen"),
    open: count("signaal", "herzien", "akkoord"),
    other: count("afgehandeld", "vervallen"),
    uncertain: count("onzeker", "verzenden"),
  };
}
export type Item = Awaited<ReturnType<typeof searchReport>>["sent"][number];
const coaching = [
  [
    "Voorbeelden toegevoegd",
    "Vraag bij eerder aanbod wat aansprak en wat afviel.",
  ],
  [
    "Vraag gewijzigd",
    "Bekijk welke informatie nog ontbreekt en stel daar één vraag over.",
  ],
  [
    "Aanhef",
    "Controleer aanspreekvorm en bekende relatie vóór het eerste concept.",
  ],
  [
    "Naar je/jij",
    "Controleer of de eerdere correspondentie een informele toon ondersteunt.",
  ],
  [
    "Afsluiting",
    "Vergelijk de afsluitingen met eerdere persoonlijke berichten.",
  ],
  [
    "Overige tekst",
    "Vergelijk de herschreven passages op ontbrekende klantcontext.",
  ],
];
export function suggestions(rows: Pick<Item, "contactId" | "net">[]) {
  return coaching
    .flatMap(([label, tip]) => {
      const count = new Set(
        rows
          .filter((r) => r.contactId && r.net?.tags.includes(label))
          .map((r) => r.contactId),
      ).size;
      return count >= 2 ? [{ label, tip, count }] : [];
    })
    .slice(0, 3);
}
export function firstChecks(rows: Item[]) {
  const first = new Map<string, Item>();
  for (const row of rows) {
    if (!row.check) continue;
    const sid = row.sourceKey.split("/")[2] || row.id;
    const key = row.contactId + "/" + sid;
    const old = first.get(key);
    if (!old || row.updatedAt < old.updatedAt) first.set(key, row);
  }
  return [...first.values()];
}
export function mature(rows: Item[]) {
  const known = rows.filter(
    (r) => r.ready && !r.stale && !r.m?.failed && r.mail?.status !== "fout",
  );
  return {
    total: known.length,
    answers: known.filter((r) => r.m?.response).length,
    base: known.filter((r) => r.m?.baseline).length,
    wishes: known.filter((r) => r.m?.linked).length,
  };
}
