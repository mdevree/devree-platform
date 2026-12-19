import { isDeepStrictEqual } from "node:util";
import {
  normalizeResult,
  normalizeSearcher,
} from "./realworksSearcherNormalization";
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { prisma } from "./prisma";
import { type Prisma } from "@prisma/client";
import { ownsSweep, type SweepLease } from "./searcherSweepLease";
import {
  type Page,
  STAGE,
  SWEEP_KEY,
  verifyPage,
  settled,
} from "./zoekerProtocol";
import { ingestSearchers } from "./realworksSearcherSync";

type Batch = {
  searchers: unknown[];
  results: unknown[];
  sweepLease: { owner: string; token: string };
  sweepPage: Page;
};
type Slot = { runId: string; index: number; phase: string; page: number };
export class LeaseLost extends Error {}
function keyName(s: Slot) {
  return STAGE + s.runId + ":" + s.index + ":" + s.phase + ":" + s.page;
}
function keyFor(runId: string) {
  const key = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!key) throw Error("Geen sleutel voor tijdelijke pagina");
  return Buffer.from(
    hkdfSync("sha256", key, runId, "devree-searcher-page-v2", 32),
  );
}
export function seal(slot: Slot, data: unknown) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(slot.runId), nonce);
  cipher.setAAD(Buffer.from(keyName(slot)));
  const msg = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), msg]).toString("base64");
}
export function unseal(slot: Slot, data: string): unknown[] {
  const bytes = Buffer.from(data, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(slot.runId),
    bytes.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(keyName(slot)));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(bytes.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}

async function current(tx: Prisma.TransactionClient, b: Batch) {
  await tx.$queryRaw`SELECT id FROM app_settings WHERE \`key\`=${SWEEP_KEY} FOR UPDATE`;
  const row = await tx.appSetting.findUniqueOrThrow({
    where: { key: SWEEP_KEY },
  });
  const lease = row.value as SweepLease;
  if (
    !lease.runId ||
    lease.protocol !== 2 ||
    !lease.state ||
    !ownsSweep(lease, b.sweepLease.owner, b.sweepLease.token, Date.now())
  )
    throw new LeaseLost();
  const ack = verifyPage(lease.state, b.sweepPage, b.searchers, b.results);
  const slot = {
    runId: lease.runId,
    index: lease.state.index,
    phase: ack.phase,
    page: ack.page,
  };
  return { lease, slot, ack };
}

export async function stagePage(b: Batch) {
  let profileWarnings = 0;
  const ready = await prisma.$transaction(async (tx) => {
    const { lease, slot, ack } = await current(tx, b);
    const last = ack.phase === "results" && ack.total <= ack.page * 50;
    if (lease.receipt && settled(lease.receipt)) {
      profileWarnings = lease.receipt.review ? 1 : 0;
      const stored = await tx.appSetting.findUniqueOrThrow({
        where: { key: keyName(slot) },
      });
      if (
        !isDeepStrictEqual(unseal(slot, String(stored.value)), b.results) ||
        JSON.stringify(lease.receipt.ids) !== JSON.stringify(ack.ids) ||
        lease.receipt.total !== ack.total
      )
        throw Error("Pagina is na opslag gewijzigd");
      return null;
    }
    const key = keyName(slot),
      value = seal(slot, ack.phase === "detail" ? b.searchers : b.results);
    await tx.appSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
    if (last) return slot;
    await tx.appSetting.update({
      where: { key: SWEEP_KEY },
      data: { value: { ...lease, receipt: ack } as Prisma.InputJsonValue },
    });
    return null;
  });
  let profiles = 0;
  if (ready) {
    const detail = { ...ready, phase: "detail", page: 1 };
    const slots = [
      detail,
      ...Array.from({ length: ready.page }, (_, i) => ({
        ...ready,
        page: i + 1,
      })),
    ];
    const pages = await prisma.appSetting.findMany({
      where: { key: { in: slots.map(keyName) } },
      select: { key: true, value: true },
    });
    const values = new Map(pages.map((row) => [row.key, row.value]));
    const [searchers, ...rest] = slots.map((s) =>
      unseal(s, String(values.get(keyName(s)))),
    );
    const results = rest.flat();
    if (results.length !== b.sweepPage.total || searchers.length !== 1)
      throw Error("Geen volledige opdracht");
    const guard = async (tx: Prisma.TransactionClient) => {
      const { slot, lease, ack } = await current(tx, b);
      if (keyName(slot) !== keyName(ready) || settled(lease.receipt))
        throw new LeaseLost();
      const all = [...(lease.state?.resultIds || []), ...ack.ids];
      const stored = await tx.appSetting.findMany({
        where: { key: { in: slots.map(keyName) } },
        select: { key: true, value: true },
      });
      if (
        normalizeSearcher(searchers[0]).searcherId !== ack.searcherId ||
        !isDeepStrictEqual(rest.at(-1), b.results) ||
        all.length !== results.length ||
        results.some((x, i) => {
          const r = normalizeResult(x);
          return (
            r.searcherId !== ack.searcherId || r.exchangeObjectId !== all[i]
          );
        }) ||
        stored.length !== slots.length ||
        stored.some((r) => values.get(r.key) !== r.value)
      )
        throw Error("Bron gewijzigd");
    };
    const processed = await ingestSearchers({ searchers, results }, guard);
    profiles = processed.profiles;
    profileWarnings = processed.profileWarnings || (profiles === 0 ? 1 : 0);
    if (
      !profileWarnings &&
      (processed.searchers !== 1 || processed.results !== results.length)
    )
      throw Error("Geen volledige opslag");
    await prisma.$transaction(async (tx) => {
      const { lease, slot, ack } = await current(tx, b);
      if (keyName(slot) !== keyName(ready) || settled(lease.receipt))
        throw new LeaseLost();
      const last = await tx.appSetting.findUniqueOrThrow({
        where: { key: keyName(slot) },
      });
      if (last.value !== values.get(keyName(slot)))
        throw Error("Pagina gewijzigd");
      await tx.appSetting.update({
        where: { key: SWEEP_KEY },
        data: {
          value: {
            ...lease,
            receipt: profileWarnings
              ? { ...ack, review: true }
              : { ...ack, published: true },
            reviewIds: profileWarnings
              ? [...new Set([...(lease.reviewIds ?? []), ack.searcherId])]
              : (lease.reviewIds ?? []),
          } as Prisma.InputJsonValue,
        },
      });
    });
  }
  return {
    success: true,
    sweepPage: b.sweepPage,
    searchers: b.searchers.length,
    results: b.results.length,
    profiles,
    profileWarnings,
  };
}
