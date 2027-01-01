import {
  checkPrefix,
  followPrefix,
  visibleSteps,
  followSteps,
  checkKey,
  checkDraft,
  type CheckCard,
} from "./searchCheck";
import {
  scanFollow,
  decideFollow,
  followReason,
  inspectFollow,
} from "./searchFollow";
import type { OfficeReview } from "@prisma/client";
import { prisma } from "../prisma";
import {purchaseChecks,buyerReason} from "./buyer";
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
const pending = [...live, ...claimed, ...followSteps];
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
  const followErrors = await scanFollow(now);
  const rounds = await prisma.officeReview.findMany({
    where: {
      kind,
      state: { in: live },
      sourceKey: { startsWith: checkPrefix },
    },
  });
  const entries = await shortlist(now, undefined, rounds);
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
    errors: followErrors,
  };
  const buyers=await purchaseChecks(active.flatMap(r=>r.contactId?[r.contactId]:[]),now);
  for (const row of active) {
    try {
      if(row.contactId && buyers.get(row.contactId)===buyerReason){
        await prisma.$transaction(tx=>revise(tx,row,"Kantoor","aankoop bevestigd",{state:"overgeslagen"}));
        stats.closed++;
        continue;
      }
      const item = entries.find((x) => x.key === row.sourceKey);
      const candidate = item && (await check(item, now));
      const state = !candidate
        ? row.sourceKey.startsWith(checkPrefix)
          ? "herzien"
          : "vervallen"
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
    if (item.key.startsWith(checkPrefix)) continue;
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
export async function waitingSearch(){
  const timers = await prisma.officeReview.findMany({
    where: {
      kind,
      sourceKey: { startsWith: followPrefix },
      state: { in: ["reactietermijn", "na_poging"] },
    },
    select: { id: true, title: true, updatedAt: true, state: true,body:true },
    orderBy: { updatedAt: "asc" },
  });
  return timers.map((t) => ({
      id: t.id,
      name: t.title.split(" · ")[1]||t.title,
      attempt:t.state==="na_poging"?t.body:null,
      next: t.state === "na_poging" ? "Eindcontrole" : "Controle tweede kanaal",
      from: new Date(+t.updatedAt + (t.state === "na_poging" ? 30 : 14) * DAY),
    })).sort((a,b)=>+a.from-+b.from);
}
export async function searchList() {
  const [items, run] = await Promise.all([
    prisma.officeReview.findMany({
      where: { kind, state: { in: [...live, ...claimed, ...visibleSteps] } },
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
    ? await shortlist(
        new Date(),
        undefined,
        items.filter((r) => r.sourceKey.startsWith(checkPrefix)),
      )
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
  const waiting=await waitingSearch();
  const buyers=await purchaseChecks(items.flatMap(r=>r.contactId?[r.contactId]:[]));
  const blocked = new Set<string>();
  for (const row of items.filter(
    (r) => visibleSteps.includes(r.state) && r.state !== "dossiercheck",
  )) {
    const record = await prisma.officeReview.findUnique({
      where: { id: row.id },
    });
    if (
      !record ||
      record.version !== row.version ||
      !(await inspectFollow(record, new Date()).catch(() => false))
    )
      blocked.add(row.id);
  }
  return {
    history,
    waiting,
    items: items.map(({ evidence, sourceKey, ...r }) => {
      const buyer=r.contactId && buyers.get(r.contactId);
      if (sourceKey.startsWith(followPrefix)) {
        const state = blocked.has(r.id) ? "dossiercheck" : r.state;
        return {
          ...r,
          state,
          reason: buyer || followReason({ ...r, state }),
          destination: null,
          follow: true,
        };
      }
      const item = candidates.find(
        (i) => i.key === sourceKey && i.id === r.contactId,
      );
      const destination =
        item && r.state === "signaal"
          ? target(item, r.title.split(" · ").at(-1) || "")
          : null;
      return {
        ...r,
        reason: buyer || evidence.slice(65),
        destination: buyer ? null : destination,
        check: sourceKey.startsWith(checkPrefix),
      };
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
export function decideSearch(d: Record<string, unknown>) {
  return processSearch(d, reviewEmail);
}

// Internal maintenance only. Never accept an actor or a send command from a draft.
export function saveAssistedSearch(d: { id: string; version: number; body: string }) {
  return processSearch({ id:d.id, version:d.version, body:d.body, cmd:"bewaren" }, "Codex op aanwijzing");
}
async function processSearch(d: Record<string, unknown>, actor: string) {
  if (typeof d.id !== "string") throw new Stale();
  const row = await prisma.officeReview.findFirst({
    where: { id: d.id, kind },
  });
  if (!row || !row.contactId) throw new Stale();
  if (row.sourceKey.startsWith(followPrefix)) {
    if(actor !== reviewEmail) throw new Stale();
    return decideFollow(row, d);
  }
  const state = nextStep(row, d),
    cmd = String(d.cmd);
  let patch: Partial<Pick<OfficeReview, "body" | "title" | "evidence">> = {};
  let blocked = false;
  if (cmd === "bewaren") patch.body = String(d.body).trim();
  if (["herzien", "akkoord", "kopiëren", "versturen"].includes(cmd)) {
    const now = new Date(),
      item = (
        await shortlist(
          now,
          row.contactId,
          row.sourceKey.startsWith(checkPrefix) ? [row] : [],
        )
      ).find((x) => x.key === row.sourceKey);
    const c = item && (await check(item, now));
    if (
      !c ||
      (cmd !== "herzien" && (card(c).evidence !== row.evidence || !c.window))
    )
      blocked = true;
    if (cmd === "versturen" && c && item && !blocked) {
      if (!row.sourceKey.startsWith(checkPrefix) && card(c).title !== row.title)
        throw new Stale();
      return sendSearch(row, d, item, c, now);
    }
    if (c && cmd === "herzien")
      patch = {
        ...card(c),
        body: c.body,
        ...(row.sourceKey.startsWith(checkPrefix) ? { title: row.title } : {}),
      };
  }
  if (cmd === "versturen" && blocked) patch.body = String(d.body);
  await prisma.$transaction((tx) =>
    revise(tx, row, actor, blocked ? "bron controleren" : cmd, {
      ...patch,
      state: blocked ? "herzien" : state,
    }),
  );
  if (blocked) throw new Stale();
  return cmd === "kopiëren" ? { body: row.body } : { ok: true };
}

// Operator-only import after reading the relationship history in Realworks.
// Never called by the worker or a public route. Validate the entire batch before inserting.
export async function prepareChecks(
  input: {
    id: number;
    sid: string;
    relation: string;
    code: string;
    name: string;
    note: string;
    text: string;
  }[],
  save = false,
) {
  if (
    !input.length ||
    input.length > 5 ||
    new Set(input.map((i) => i.id)).size !== input.length
  )
    throw new Stale();
  const now = new Date();
  const owner = await prisma.user.findFirstOrThrow({
    where: { email: reviewEmail, active: true },
    select: { id: true },
  });
  const cards: CheckCard[] = [];
  for (const a of input) {
    const s = await prisma.realworksSearcher.findUnique({
      where: { searcherId: a.sid },
    });
    if (
      !s?.clientEmail ||
      s.relationSystemId !== a.relation ||
      s.mauticContactId !== a.id
    )
      throw new Stale();
    const reason = "RW " + a.code + " · " + a.note;
    if (!validText(reason, 125)) throw new Stale();
    cards.push({
      contactId: a.id,
      sourceKey: checkKey(a.id, a.sid, a.relation, s.clientEmail),
      title: "Zoekopdracht · " + a.name + " · E-mail",
      body: checkDraft(a.name, a.text),
      createdAt: now,
      evidence: "0".repeat(64) + " " + reason,
    });
  }
  const list = await shortlist(now, undefined, cards);
  for (const row of cards) {
    const item = list.find((e) => e.key === row.sourceKey);
    const c = item && (await check(item, now));
    if (
      !c ||
      !c.window ||
      !c.name ||
      !row.evidence.slice(65).startsWith("RW " + c.name + " ") ||
      !item ||
      !target(item, c.channel)
    )
      throw new Error("Bron controleren " + row.contactId);
    row.evidence = card(c).evidence;
  }
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${owner.id} FOR UPDATE`;
    const created = [];
    for (const row of cards) {
      const existing = await tx.officeReview.findFirst({
        where: {
          kind,
          contactId: row.contactId,
          OR: [
            { state: { in: pending } },
            { sourceKey: row.sourceKey },
            { updatedAt: { gte: new Date(+now - 14 * DAY) } },
          ],
        },
      });
      if (existing) throw new Stale();
      if (save)
        await insertReview(
          tx,
          { ...row, kind, ownerId: owner.id, state: "signaal" },
          "Kantoor",
        );
      created.push(row.contactId);
    }
    return { save, created };
  });
}
