import { NextResponse } from "next/server";
import { attachMail, PROPOSAL_MAIL_KEY } from "@/lib/proposalMail";
import { prisma } from "@/lib/prisma";
import { proposalWatch } from "@/lib/proposalWatch";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export async function GET() {
  try {
    // Dezelfde actuele kantoorsessie als bij Opvolging. Geen webhooktoegang.
    if (!(await whatsappMobileActor()))
      return reply({ error: "Log opnieuw in." }, 401);
    const [watch, snapshot] = await Promise.all([
      proposalWatch(),
      prisma.appSetting.findUnique({
        where: { key: PROPOSAL_MAIL_KEY }, select: { value: true },
      }).catch(() => null),
    ]);
    return reply(attachMail(watch, snapshot?.value));
  } catch {
    return reply(
      { error: "Offertecontrole kon niet volledig worden gelezen." },
      503,
    );
  }
}
