import {
  accepts,
  STAGE,
  v2Allowed,
  preferNewReader,
  reviewMissing,
} from "@/lib/zoekerProtocol";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isAuthorized } from "@/lib/apiAuth";
import {
  claimSweep,
  ownsSweep,
  SWEEP_INTERVAL,
  SWEEP_LEASE,
  type SweepLease,
} from "@/lib/searcherSweepLease";
const KEY = "realworks_searchers_sweep_43746";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, x-webhook-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers });
}
export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request)))
    return NextResponse.json(
      { error: "Niet geautoriseerd" },
      { status: 401, headers },
    );
  const b = await request.json().catch(() => null);
  if (
    !b ||
    typeof b.owner !== "string" ||
    b.owner.length > 100 ||
    !b.owner ||
    ![
      "claim",
      "heartbeat",
      "checkpoint",
      "complete",
      "release",
      "missing",
    ].includes(b.action)
  )
    return NextResponse.json(
      { error: "Ongeldig verzoek" },
      { status: 400, headers },
    );
  if (
    b.action === "checkpoint" &&
    (!b.state ||
      !Array.isArray(b.state.ids) ||
      b.state.ids.length > 20000 ||
      !b.state.ids.every((id: unknown) => typeof id === "string") ||
      !Number.isInteger(b.state.index) ||
      b.state.index < 0 ||
      b.state.index > b.state.ids.length ||
      !["detail", "results"].includes(b.state.phase) ||
      !Number.isInteger(b.state.page) ||
      b.state.page < 1 ||
      typeof b.state.startedAt !== "string")
  )
    return NextResponse.json(
      { error: "Ongeldige voortgang" },
      { status: 400, headers },
    );
  try {
    // Upsert before the transaction ensures a lockable row on first installation.
    await prisma.appSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: {} },
      update: {},
    });
    const result = await prisma.$transaction(async (tx) => {
      // A database row lock serializes claims across processes and deployments.
      await tx.$queryRaw`SELECT id FROM app_settings WHERE \`key\`=${KEY} FOR UPDATE`;
      const row = await tx.appSetting.findUniqueOrThrow({
        where: { key: KEY },
      });
      const current = row.value as SweepLease;
      const now = Date.now();
      if (
        (current.protocol === 2 || b.protocol === 2) &&
        !v2Allowed(request.headers.get("x-webhook-secret"))
      )
        return { granted: false };
      let next: SweepLease;
      if (b.action === "claim") {
        if (
          b.protocol !== 2 &&
          process.env.REALWORKS_SEARCHERS_V2 === "1" &&
          preferNewReader(current, now)
        )
          return { granted: false };
        const claimed = claimSweep(current, b.owner, now, randomUUID());
        if (!claimed)
          return {
            granted: false,
            nextRunAt: current.nextRunAt,
            expiresAt: current.expiresAt,
          };
        const protocol = b.protocol === 2 ? 2 : 1;
        if (
          (current.state || (current.expiresAt && current.expiresAt > now)) &&
          (current.protocol || 1) !== protocol
        )
          return { granted: false };
        next = { ...claimed, protocol, runId: claimed.runId || randomUUID() };
        if (protocol === 2 && !next.state && !next.knownIds)
          next.knownIds = (
            await tx.realworksSearcher.findMany({
              where: {
                status: { in: ["LOPEND", "WACHT", "ACTIVE", "WAITING"] },
              },
              select: { searcherId: true },
            })
          ).map((s) => s.searcherId);
      } else {
        if (
          typeof b.token !== "string" ||
          !ownsSweep(current, b.owner, b.token, now)
        )
          return { granted: false };
        next = { ...current, expiresAt: now + SWEEP_LEASE };
        if (b.action === "missing") {
          const reviewed = reviewMissing(next, b.searcherId);
          if (!reviewed) return { granted: false };
          if (current.receipt && current.state) {
            await tx.appSetting.deleteMany({
              where: {
                key:
                  STAGE +
                  current.runId +
                  ":" +
                  current.state.index +
                  ":detail:1",
              },
            });
          }
          next = reviewed;
        }
        if (b.action === "checkpoint") {
          if (current.protocol === 2) {
            if (!accepts(current, b.state)) return { granted: false };
            if (current.state && b.state.index > current.state.index) {
              await tx.appSetting.deleteMany({
                where: {
                  key: {
                    startsWith:
                      STAGE + current.runId + ":" + current.state.index + ":",
                  },
                },
              });
            }
            delete next.receipt;
          } else if (b.state.activeIds) return { granted: false };
          next.state = b.state;
        }
        if (b.action === "release") {
          delete next.expiresAt;
          delete next.owner;
          delete next.token;
          if (!next.state) {
            delete next.runId;
            delete next.protocol;
          }
        }
        if (b.action === "complete") {
          if (
            !current.state ||
            current.state.index !== current.state.ids.length
          )
            return { granted: false };
          next = {
            nextRunAt: now + SWEEP_INTERVAL,
            state: null,
            knownIds:
              current.protocol === 2
                ? current.state.ids
                : [
                    ...new Set([
                      ...current.state.ids,
                      ...(current.lastReviewIds ?? []),
                    ]),
                  ],
            managedIds:
              current.protocol === 2 ? current.state.ids : current.managedIds,
            lastReviewIds:
              current.protocol === 2
                ? (current.reviewIds ?? [])
                : current.lastReviewIds,
            lastActiveIds:
              current.protocol === 2 ? current.state.activeIds : undefined,
          };
        }
      }
      await tx.appSetting.update({
        where: { key: KEY },
        data: { value: JSON.parse(JSON.stringify(next)) },
      });
      const knownIds =
        b.action === "claim" && !next.state
          ? next.knownIds ||
            (
              await tx.realworksSearcher.findMany({
                where: {
                  lastSyncedAt: { gte: new Date(now - 24 * 60 * 60 * 1000) },
                  status: { in: ["LOPEND", "WACHT", "ACTIVE", "WAITING"] },
                },
                select: { searcherId: true },
              })
            ).map((s) => s.searcherId)
          : [];
      // An older reader cannot move past an unavailable historical detail.
      // Keep these IDs server-side for the next protocol 2 round.
      const offered =
        next.protocol === 1 && next.lastReviewIds?.length
          ? knownIds.filter((id) => !next.lastReviewIds?.includes(id))
          : knownIds;
      return { granted: true, ...next, knownIds: offered };
    });
    return NextResponse.json(result, { headers });
  } catch {
    return NextResponse.json(
      { error: "Centrale planning niet beschikbaar" },
      { status: 503, headers },
    );
  }
}
