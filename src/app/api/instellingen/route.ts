import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROPOSAL_MAIL_KEY } from "@/lib/proposalMail";
import {CHECK,STAGE,SWEEP_KEY} from "@/lib/zoekerProtocol";
import { auth } from "@/lib/auth";

/**
 * GET /api/instellingen
 * Haal alle app-instellingen op als key-value object
 */
export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const settings = await prisma.appSetting.findMany({ where: { NOT: [{ key: PROPOSAL_MAIL_KEY },{key:SWEEP_KEY},{key:{startsWith:STAGE}},{key:{startsWith:CHECK}},{key:{startsWith:"pbx.click."}},{key:{startsWith:"wa_preference"}},{key:{startsWith:"profile_lock:"}},{key:{startsWith:"profile_review:"}},{key:{startsWith:"agenda.ical."}}] } });

  // Zet om naar key-value object
  const result: Record<string, unknown> = {};
  for (const s of settings) {
    result[s.key] = s.value;
  }

  return NextResponse.json(result);
}

/**
 * PATCH /api/instellingen
 * Sla één of meerdere instellingen op
 * Body: { key: string, value: unknown } of { settings: { key: string, value: unknown }[] }
 */
export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const data = await request.json();

  // Ondersteuning voor zowel enkelvoudige als batch-updates
  const updates: { key: string; value: unknown }[] = [];

  if (data.settings && Array.isArray(data.settings)) {
    updates.push(...data.settings);
  } else if (data.key !== undefined) {
    updates.push({ key: data.key, value: data.value });
  } else {
    // Object met key-value paren
    for (const [key, value] of Object.entries(data)) {
      updates.push({ key, value });
    }
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: "Geen instellingen meegegeven" }, { status: 400 });
  }

  // The Office mail snapshot is maintained only by the internal read-only scanner.
  // Use database collation for the comparison, including case and trailing spaces.
  const keys = updates.map(({ key }) => key);
  if (keys.some(k => typeof k !== "string" || !k.trim())) {
    return NextResponse.json({ error: "Ongeldige instelling" }, { status: 400 });
  }
  const reserved = await prisma.appSetting.findFirst({
    where: { AND: [{OR:[{ key: PROPOSAL_MAIL_KEY },{key:SWEEP_KEY},{key:{startsWith:STAGE}},{key:{startsWith:CHECK}},{key:{startsWith:"pbx.click."}},{key:{startsWith:"wa_preference"}},{key:{startsWith:"profile_lock:"}},{key:{startsWith:"profile_review:"}},{key:{startsWith:"agenda.ical."}}]}, { key: { in: keys } }] },
    select: { id: true },
  });
  if (reserved || keys.some(k => [PROPOSAL_MAIL_KEY,SWEEP_KEY].includes(k.trim().toLowerCase())||[CHECK,STAGE,"pbx.click.","wa_preference","profile_lock:","profile_review:","agenda.ical."].some(prefix=>k.trim().toLowerCase().startsWith(prefix)))) {
    return NextResponse.json({ error: "Gereserveerde instelling" }, { status: 400 });
  }

  await prisma.$transaction(
    updates.map(({ key, value }) =>
      prisma.appSetting.upsert({
        where: { key },
        update: { value: value as Parameters<typeof prisma.appSetting.upsert>[0]["update"]["value"] },
        create: { key, value: value as Parameters<typeof prisma.appSetting.create>[0]["data"]["value"] },
      })
    )
  );

  return NextResponse.json({ success: true });
}
