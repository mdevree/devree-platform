import { NextRequest } from "next/server";
import {
  whatsappMobileActor,
  sameWhatsAppMobileOrigin,
} from "@/lib/whatsappMobileAccess";
import { validOrigin } from "@/lib/office/source";
import { saveOrigin } from "@/lib/office/origins";
export async function POST(req: NextRequest) {
  const actor = await whatsappMobileActor();
  if (!actor || !sameWhatsAppMobileOrigin(req))
    return Response.json({ error: "Log opnieuw in." }, { status: 403 });
  const data = await req.json().catch(() => null);
  if (
    !data ||
    typeof data.projectId !== "string" ||
    !Number.isSafeInteger(data.version) ||
    !validOrigin(data.origin) ||
    data.origin.evidence.length > 190
  )
    return Response.json(
      {
        error: "Controleer de bron. Geef aan waar de klant dit heeft verteld.",
      },
      { status: 400 },
    );
  try {
    const { channel, reason, evidence } = data.origin;
    const version = await saveOrigin(
      data.projectId,
      { channel, reason, evidence },
      actor.id,
      data.version,
    );
    return Response.json({ version });
  } catch {
    return Response.json(
      {
        error:
          "Opslaan niet bevestigd. Controleer het project en de actuele versie.",
      },
      { status: 409 },
    );
  }
}
