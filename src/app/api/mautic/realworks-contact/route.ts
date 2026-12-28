import { NextRequest, NextResponse } from "next/server";
import { mappedContact, saveMappedContact } from "@/lib/contactSave";
import { prisma } from "@/lib/prisma";
export async function POST(req: NextRequest) {
  if (
    !process.env.N8N_WEBHOOK_SECRET ||
    req.headers.get("x-webhook-secret") !== process.env.N8N_WEBHOOK_SECRET
  )
    return new Response(null, { status: 401 });
  const input = await req.json().catch(() => null);
  const fields = mappedContact(input?.fields);
  const preview = input?.preview === true;
  const started = Date.now();
  const result = fields
    ? await saveMappedContact(fields, preview).catch(
        () =>
          ({
            status: "error",
            code: "contact_unconfirmed",
            reason: "Opslag of controle niet bevestigd. Controleer de kaart.",
            statusCode: 503,
          }) as const,
      )
    : ({
        status: "error",
        code: "invalid_fields",
        reason: "Ongeldige contactgegevens.",
        statusCode: 422,
      } as const);
  if (!preview) {
    const failed = result.status === "error";
    await prisma.realworksSyncEvent
      .create({
        data: {
          eventType: "contact.server",
          source: "n8n",
          status: failed ? "failed" : "processed",
          ignoredReason: failed ? result.code : null,
          rcode: fields?.realworks_code,
          systemid: fields?.systemid,
          matchStrategy: result.status === "ok" ? result.matchStrategy : null,
          payload: {
            homePhone: result.status === "ok" ? result.homeSkipped ?? result.homeField ?? null : null,
            durationMs: Date.now() - started,
            contactId: result.status === "ok" ? result.mauticContactId : null,
          },
        },
      })
      .catch(() => console.error("Contactregistratie mislukt"));
  }
  // n8n forwards the business status to the browser via its existing response nodes.
  return NextResponse.json(result);
}
