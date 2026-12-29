import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { DAY, digest } from "./moveRules";
import { midnight } from "./time";
import { parseMarketSearch, type MarketSearch } from "../whatsappMarketHomes";
import type { ReplyResources } from "../whatsappRecommendationContext";

type Lookup = ReplyResources["findMarket"];
type Memo = {
  hash: string;
  status: string;
  nextCheck: Date;
  marketQuery: unknown;
  marketHash: string | null;
};
export async function skipDecision(
  old: Memo | null,
  hash: string,
  now: Date,
  lookup: Lookup,
) {
  if (!old || old.nextCheck <= now) return false;
  if (old.status === "busy") return true;
  if (old.status !== "quiet" || old.hash !== hash) return false;
  if (!old.marketQuery) return true;
  return (
    !!lookup &&
    digest(await lookup(parseMarketSearch(old.marketQuery))) === old.marketHash
  );
}
export function nextDecision(now: Date, report: string, expires: Date) {
  // A promised day or a cooling-off interval can become relevant without new evidence.
  if (!report) return expires;
  if (
    /\b(?:uur|middag|ochtend|avond|later vandaag)\b|\d{1,2}:\d\d/i.test(report)
  )
    return new Date(Math.min(+midnight(now, 1), +now + 6 * 3600000));
  return midnight(now, 1);
}
export async function evaluateOnce(options: {
  appointment: string;
  capture?: (
    query: MarketSearch | undefined,
    marketHash: string | null,
  ) => void;
  evidence: unknown;
  now: Date;
  report: string;
  dryRun: boolean;
  resources: ReplyResources;
  generate: (r: ReplyResources) => Promise<{ body: string }>;
}) {
  const { now, report, dryRun, resources, generate } = options;
  const sourceKey = "viewing:" + options.appointment;
  const old = await prisma.serviceDecision.findUnique({ where: { sourceKey } });
  const hash = digest(["v1", options.evidence, resources]);
  if (await skipDecision(old, hash, now, resources.findMarket)) return null;
  if (dryRun) return generate(resources);
  const token = randomUUID();
  const expires = new Date(+now + 15 * DAY);
  const lease = {
    hash,
    token,
    status: "busy",
    nextCheck: new Date(+now + 180000),
    expires,
    marketQuery: Prisma.DbNull,
    marketHash: null,
  };
  if (old) {
    if (
      !(
        await prisma.serviceDecision.updateMany({
          where: { sourceKey, token: old.token, status: old.status },
          data: lease,
        })
      ).count
    )
      return null;
  } else {
    try {
      await prisma.serviceDecision.create({ data: { sourceKey, ...lease } });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      )
        return null;
      throw e;
    }
  }
  let query: MarketSearch | undefined,
    marketHash: string | null = null;
  const lookup = resources.findMarket;
  try {
    const result = await generate({
      ...resources,
      findMarket: lookup
        ? async (q) => {
            // Reuse the validated, bounded search only to compare actual matches locally.
            const checked = parseMarketSearch(q);
            const { cities, maxPrice, minPrice, bedrooms, kind, keywords } =
              checked;
            query = { cities, maxPrice, minPrice, bedrooms, kind, keywords };
            const homes = await lookup(checked);
            marketHash = digest(homes);
            return homes;
          }
        : undefined,
    });
    options.capture?.(query, marketHash);
    if (!result.body) {
      await prisma.serviceDecision.updateMany({
        where: { sourceKey, token },
        data: {
          status: "quiet",
          nextCheck: nextDecision(now, report, expires),
          marketQuery: query || Prisma.DbNull,
          marketHash,
        },
      });
    }
    // A positive proposal keeps the short lease until its transaction creates the unique draft.
    return result;
  } catch (e) {
    await prisma.serviceDecision.deleteMany({ where: { sourceKey, token } });
    throw e;
  }
}
