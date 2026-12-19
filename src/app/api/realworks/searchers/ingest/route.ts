import { v2Allowed, partitionCaptures, SWEEP_KEY } from "@/lib/zoekerProtocol";
import { LeaseLost, stagePage } from "@/lib/zoekerStage";
import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { ingestSearchers, serialIngest } from "@/lib/realworksSearcherSync";
import { prisma } from "@/lib/prisma";
import { ownsSweep, type SweepLease } from "@/lib/searcherSweepLease";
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
  const body = await request.json().catch(() => null);
  if (
    !body ||
    !Array.isArray(body.searchers) ||
    !Array.isArray(body.results) ||
    body.searchers.length > 100 ||
    body.results.length > 100
  )
    return NextResponse.json(
      { error: "Ongeldige zoekersbatch" },
      { status: 400, headers },
    );
  if (body.sweepPage) {
    if (
      !v2Allowed(request.headers.get("x-webhook-secret")) ||
      !body.sweepLease?.token ||
      !body.sweepLease?.owner
    )
      return NextResponse.json(
        { error: "Geen ronde" },
        { status: 400, headers },
      );
    try {
      return NextResponse.json(await serialIngest(() => stagePage(body)), {
        headers,
      });
    } catch (e) {
      return NextResponse.json(
        { error: "Pagina niet bevestigd" },
        { status: e instanceof LeaseLost ? 409 : 503, headers },
      );
    }
  }
  try {
    return await serialIngest(async () => {
      const row = await prisma.appSetting.findUnique({
        where: { key: SWEEP_KEY },
      });
      const lease = (row?.value ?? {}) as SweepLease;
      if (
        body.sweepLease &&
        (lease.protocol === 2 ||
          !ownsSweep(
            lease,
            body.sweepLease.owner,
            body.sweepLease.token,
            Date.now(),
          ))
      )
        return NextResponse.json(
          { error: "Ronde verlopen of overgenomen" },
          { status: 409, headers },
        );
      const batch = body.sweepLease
        ? { ...body, scheduled: 0 }
        : partitionCaptures(lease, body);
      const outcome =
        batch.searchers.length || batch.results.length
          ? await ingestSearchers(batch)
          : { searchers: 0, results: 0, profiles: 0, profileWarnings: 0 };
      return NextResponse.json(
        { success: true, ...outcome, scheduled: batch.scheduled },
        { headers },
      );
    });
  } catch {
    return NextResponse.json(
      { error: "Zoekersbatch niet volledig verwerkt; opnieuw proberen" },
      { status: 503, headers },
    );
  }
}
