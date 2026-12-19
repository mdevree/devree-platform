import { NextRequest, NextResponse } from "next/server";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { getZoekDetail } from "@/lib/zoekersBalie";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const answer = (value: unknown, status = 200) =>
    NextResponse.json(value, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!(await whatsappMobileActor()))
    return answer({ error: "Geen actieve sessie" }, 401);
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!/^[a-zA-Z0-9_-]{1,60}\.\d{13}$/.test(id))
    return answer({ error: "Ververs de lijst" }, 400);
  try {
    const detail = await getZoekDetail(id);
    return detail ? answer(detail) : answer({ error: "Ververs de lijst" }, 409);
  } catch {
    return answer({ error: "Controle niet beschikbaar" }, 503);
  }
}
