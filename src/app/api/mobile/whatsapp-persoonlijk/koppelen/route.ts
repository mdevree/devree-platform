import { NextRequest, NextResponse } from "next/server";
import { sameWhatsAppMobileOrigin, whatsappMobileActor } from "@/lib/whatsappMobileAccess";

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
const reply = (state: string, status = 200) => NextResponse.json({ state }, { status, headers });

export async function POST(req: NextRequest) {
  if (!sameWhatsAppMobileOrigin(req) || !(await whatsappMobileActor())?.personal) return reply("Geen toegang", 403);
  const base = process.env.WAHA_PERSONAL_API_URL, key = process.env.WAHA_PERSONAL_API_KEY;
  const session = process.env.WAHA_PERSONAL_SESSION;
  if (!base || !key || !session) return reply("Persoonlijke koppeling ontbreekt", 503);
  const endpoint = "/api/sessions/" + encodeURIComponent(session);
  async function waha(path: string, method = "GET", accept = "application/json") {
    const res = await fetch(new URL(path, base), { method, headers: { "X-Api-Key": key!, Accept: accept },
      signal: AbortSignal.timeout(6000), redirect: "error", cache: "no-store" });
    if (!res.ok) throw Error("WAHA niet gereed");
    return res;
  }
  try {
    const { status } = await (await waha(endpoint)).json();
    if (status === "WORKING") return reply("Gekoppeld");
    if (status === "STOPPED" || status === "FAILED") {
      await waha(endpoint + (status === "FAILED" ? "/restart" : "/start"), "POST");
      return reply("Starten");
    }
    if (status !== "SCAN_QR_CODE") return reply("Starten");
    const qr = await waha("/api/" + encodeURIComponent(session) + "/auth/qr", "GET", "image/png");
    if (!qr.headers.get("content-type")?.startsWith("image/png")) throw Error("QR ontbreekt");
    return new Response(await qr.arrayBuffer(), { headers: { ...headers, "content-type": "image/png" } });
  } catch { return reply("Koppeling tijdelijk niet beschikbaar", 503); }
}
