import type { OfficeReview } from "@prisma/client";
import { prisma } from "../prisma";
import { reviewEmail } from "../listingSearch";
import { Hold } from "../profile/serviceContext";
import { sendSearch, target } from "./searchDelivery";
import { assess, shortlist } from "./searchCandidates";
import { localDay, localStamp } from "./time";
import { DAY, validText } from "./moveRules";
import { insertReview, revise, Stale } from "./work";

const kind = "zoekadvies",
  key = "last_search_review";
const live = ["signaal", "akkoord", "herzien"];
const claimed = ["verzenden", "onzeker"];
const pending = [...live, ...claimed];
type Checked = NonNullable<Awaited<ReturnType<typeof assess>>>;
function card(c: Checked) {
  return {
    title: [c.title, c.name, c.channel].join(" · ").slice(0, 185),
    evidence: c.hash + " " + c.reason.slice(0, 125),
  };
}
export function ready(at: Date | undefined, now: Date) {
  return (
    localStamp(now).slice(11, 16) >= "08:00" &&
    (!at || localDay(at) < localDay(now))
  );
}
async function check(item: Parameters<typeof assess>[0], now: Date) {
  try {
    return await assess(item, now);
  } catch (e) {
    if (e instanceof Hold) return null;
    throw e;
  }
}
export async function scanSearch(now = new Date()) {
  const previous = await prisma.appSetting.findUnique({ where: { key } });
  if (!ready(previous?.updatedAt, now)) return;
  const owner = await prisma.user.findFirstOrThrow({
    where: { email: reviewEmail, active: true },
    select: { id: true },
  });
  const entries = await shortlist(now);
  const old = await prisma.officeReview.findMany({
    where: {
      kind,
      ownerId: owner.id,
      OR: [
        { state: { in: pending } },
        { sourceKey: { in: entries.map((x) => x.key) } },
        { updatedAt: { gte: new Date(+now - 14 * DAY) } },
      ],
    },
  });
  const active = old.filter((r) => live.includes(r.state));
  const stats = {
    at: now.toISOString(),
    checked: entries.length,
    created: 0,
    closed: 0,
    errors: 0,
  };
  for (const row of active) {
    try {
      const item = entries.find((x) => x.key === row.sourceKey);
      const candidate = item && (await check(item, now));
      const state = !candidate
        ? "vervallen"
        : row.evidence !== card(candidate).evidence
          ? "herzien"
          : null;
      if (state && state !== row.state) {
        await prisma.$transaction((tx) =>
          revise(tx, row, "Kantoor", "dagcontrole", { state }),
        );
        if (state === "vervallen") stats.closed++;
      }
    } catch {
      stats.errors++;
    }
  }
  for (const item of entries) {
    const expired = old.find(
      (r) => r.sourceKey === item.key && r.state === "vervallen",
    );
    if (
      old.some(
        (r) =>
          r.state !== "vervallen" &&
          (r.sourceKey === item.key ||
            (r.contactId === item.id &&
              (pending.includes(r.state) ||
                +now - Number(r.updatedAt) < 14 * DAY))),
      )
    )
      continue;
    if (active.length - stats.closed + stats.created >= 5) break;
    try {
      const candidate = await check(item, now);
      if (!candidate) continue;
      const saved = await prisma.$transaction(async (tx) => {
        // Serialize simultaneous jobs per owner. The unique source key also protects retries.
        await tx.$queryRaw`SELECT id FROM users WHERE id=${owner.id} FOR UPDATE`;
        if (
          await tx.officeReview.findFirst({
            where: {
              kind,
              contactId: item.id,
              state: { not: "vervallen" },
              OR: [
                { state: { in: pending } },
                { sourceKey: item.key },
                { updatedAt: { gte: new Date(+now - 14 * DAY) } },
              ],
            },
          })
        )
          return false;
        if (expired)
          await revise(tx, expired, "Kantoor", "opnieuw beschikbaar", {
            state: "herzien",
          });
        else
          await insertReview(
            tx,
            {
              kind,
              ownerId: owner.id,
              contactId: item.id,
              projectId: candidate.project,
              sourceKey: item.key,
              state: "signaal",
              body: candidate.body,
              ...card(candidate),
            },
            "Kantoor",
          );
        return true;
      });
      if (saved) stats.created++;
    } catch {
      stats.errors++;
    }
  }
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: stats },
    update: { value: stats },
  });
  return stats;
}
export async function searchList() {
  const [items, run] = await Promise.all([
    prisma.officeReview.findMany({
      where: { kind, state: { in: pending } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        contactId: true,
        projectId: true,
        sourceKey: true,
        title: true,
        body: true,
        evidence: true,
        state: true,
        version: true,
        createdAt: true,
      },
    }),
    prisma.appSetting.findUnique({ where: { key } }),
  ]);
  const candidates = items.some((r) => r.state === "signaal")
    ? await shortlist(new Date())
    : [];
  const history = await prisma.officeReview.findMany({
    where: {
      kind,
      state: "verzonden",
      updatedAt: { gte: new Date(Date.now() - 7 * DAY) },
    },
    select: { id: true, title: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 20,
  });
  return {
    history,
    items: items.map(({ evidence, sourceKey, ...r }) => {
      const item = candidates.find(
        (i) => i.key === sourceKey && i.id === r.contactId,
      );
      const destination =
        item && r.state === "signaal"
          ? target(item, r.title.split(" · ").at(-1) || "")
          : null;
      return { ...r, reason: evidence.slice(65), destination };
    }),
    run: run?.value ?? null,
  };
}
export function nextStep(
  r: Pick<OfficeReview, "state" | "body" | "version">,
  d: Record<string, unknown>,
) {
  if (
    !live.includes(r.state) ||
    d.version !== r.version ||
    !validText(d.body, 1800)
  )
    throw new Stale();
  if (d.cmd === "versturen" && d.checked === true && r.state === "signaal")
    return "verzenden";
  if (d.cmd === "bewaren" && r.state !== "herzien") return "signaal";
  if (d.body !== r.body) throw new Stale();
  if (d.cmd === "overslaan") return "overgeslagen";
  if (d.cmd === "afgerond") return "afgehandeld";
  if (d.cmd === "herzien") return "signaal";
  if (d.cmd === "akkoord" && d.checked === true && r.state === "signaal")
    return "akkoord";
  if (d.cmd === "kopiëren" && r.state === "akkoord") return "akkoord";
  throw new Stale();
}
export async function decideSearch(d: Record<string, unknown>) {
  if (typeof d.id !== "string") throw new Stale();
  const row = await prisma.officeReview.findFirst({
    where: { id: d.id, kind },
  });
  if (!row || !row.contactId) throw new Stale();
  const state = nextStep(row, d),
    cmd = String(d.cmd);
  let patch: Partial<Pick<OfficeReview, "body" | "title" | "evidence">> = {};
  let blocked = false;
  if (cmd === "bewaren") patch.body = String(d.body).trim();
  if (["herzien", "akkoord", "kopiëren", "versturen"].includes(cmd)) {
    const now = new Date(),
      item = (await shortlist(now, row.contactId)).find(
        (x) => x.key === row.sourceKey,
      );
    const c = item && (await check(item, now));
    if (
      !c ||
      (cmd !== "herzien" && (card(c).evidence !== row.evidence || !c.window))
    )
      blocked = true;
    if (cmd === "versturen" && c && item && !blocked) {
      if (card(c).title !== row.title) throw new Stale();
      return sendSearch(row, d, item, c, now);
    }
    if (c && cmd === "herzien") patch = { ...card(c), body: c.body };
  }
  if (cmd === "versturen" && blocked) patch.body = String(d.body);
  await prisma.$transaction((tx) =>
    revise(tx, row, reviewEmail, blocked ? "bron controleren" : cmd, {
      ...patch,
      state: blocked ? "herzien" : state,
    }),
  );
  if (blocked) throw new Stale();
  return cmd === "kopiëren" ? { body: row.body } : { ok: true };
}
