import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { normalizeAdsTouchpoint } from "@/lib/adsAttribution";
import { prisma } from "@/lib/prisma";

const ALLOWED_ORIGINS = new Set([
  "https://www.devreemakelaardij.nl",
  "https://devreemakelaardij.nl",
]);

function corsHeaders(origin: string | null) {
  if (!origin || !ALLOWED_ORIGINS.has(origin))
    return new Headers({ Vary: "Origin" });
  return {
    "Access-Control-Allow-Origin": origin,
    // JSON sendBeacon uses the credentials mode. This endpoint neither reads a session nor returns user data.
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get("origin");
  return new NextResponse(null, {
    status: origin && ALLOWED_ORIGINS.has(origin) ? 204 : 403,
    headers: corsHeaders(origin),
  });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return NextResponse.json(
      { error: "Origin niet toegestaan" },
      { status: 403, headers },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Ongeldig JSON-verzoek" },
      { status: 400, headers },
    );
  }

  let normalized: ReturnType<typeof normalizeAdsTouchpoint>;
  try {
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw Error("Ongeldige meting");
    const analytics = body.consentAnalytics === "granted";
    const marketing = body.consentMarketing === "granted";
    if (!analytics && !marketing)
      return new NextResponse(null, { status: 204, headers });
    // No headers, cookies, full URLs, visitor IDs or referrer data are copied into the measurement.
    const path =
      typeof body.pagePath === "string" ? body.pagePath.split(/[?#]/)[0] : "";
    normalized = normalizeAdsTouchpoint(
      {
        eventType: body.eventType,
        occurredAt: body.occurredAt,
        sourceLabel: body.sourceLabel,
        pagePath: path,
        consentAnalytics: analytics ? "granted" : "unknown",
        consentMarketing: marketing
          ? "granted"
          : body.consentMarketing === "denied"
            ? "denied"
            : "unknown",
        dvSessionId: analytics ? body.dvSessionId : null,
        ...(marketing
          ? {
              gclid: body.gclid,
              gbraid: body.gbraid,
              wbraid: body.wbraid,
              utmSource: body.utmSource,
              utmMedium: body.utmMedium,
              utmCampaign: body.utmCampaign,
            }
          : {}),
      },
      {},
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Ongeldig touchpoint" },
      { status: 400, headers },
    );
  }

  try {
    const touchpoint = await prisma.adsTouchpoint.create({ data: normalized });
    return NextResponse.json(
      { success: true, duplicate: false, id: touchpoint.id },
      { status: 201, headers },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json({ success: true, duplicate: true }, { headers });
    }
    console.error("[ads-touchpoints] opslaan mislukt", error);
    return NextResponse.json(
      { error: "Opslaan mislukt" },
      { status: 500, headers },
    );
  }
}
