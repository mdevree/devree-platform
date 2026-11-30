import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchContactByPhone, addContactPoints } from "@/lib/mautic";
import {
  getContactNumber,
  calculateCallPoints,
} from "@/lib/phone";
import { officeCallKey } from "@/lib/officeCall";
import { callEmitter, type CallEvent } from "@/lib/callStream";
import { findAutoProjectForCall } from "@/lib/callProjects";

/**
 * POST /api/calls/webhook
 * Ontvangt call data van n8n (Voys webhook doorgestuurd)
 * Verwerkt alle statussen: ringing, in-progress, ended
 */
export async function POST(request: NextRequest) {
  try {
    // Optionele webhook secret verificatie
    const webhookSecret = request.headers.get("x-webhook-secret");
    if (
      process.env.N8N_WEBHOOK_SECRET &&
      webhookSecret !== process.env.N8N_WEBHOOK_SECRET
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const payload = await request.json();

    // Parse velden (zowel direct als genest via body)
    const data = payload.body || payload;

    const callId = data.call_id;
    const timestamp = data.timestamp
      ? new Date(data.timestamp)
      : new Date();
    const status = data.status || "unknown";
    const reason = data.reason || null;
    const direction = data.direction || "inbound";
    const callerNumber = data.caller?.number || data.caller_number || "";
    const callerName = data.caller?.name || data.caller_name || null;
    const destinationNumber =
      data.destination?.number || data.destination_number || "";
    const destinationUser =
      data.destination?.target?.user_emails?.[0] || data.destinationUser || null;

    if (!callId) {
      return NextResponse.json(
        { error: "call_id is verplicht" },
        { status: 400 }
      );
    }

    // Bepaal contactnummer
    const contactNumber = getContactNumber(
      direction,
      callerNumber,
      destinationNumber
    );

    const routeKey = officeCallKey(direction, callerNumber, destinationNumber);
    const officeHistory = Boolean(routeKey && (await prisma.appSetting.findUnique({
      where: { key: routeKey }, select: { value: true },
    }))?.value === true);

    // Zoek contact in Mautic
    let mauticContactId: number | null = null;
    let contactName: string | null = officeHistory ? "Kantoorhistorie" : null;
    let contactFound = false;

    if (contactNumber && !officeHistory) {
      try {
        const contact = await searchContactByPhone(contactNumber, true);
        if (contact) {
          mauticContactId = contact.id;
          contactName =
            `${contact.firstname} ${contact.lastname}`.trim() || null;
          contactFound = true;
        }
      } catch (error) {
        console.error("Mautic zoekfout:", error);
      }
    }

    // Bereken punten (alleen bij ended calls)
    const points =
      status === "ended" && !officeHistory ? calculateCallPoints(direction, reason) : 0;

    // Bestond deze call al? Bepaalt of we de Mautic-punten al toegekend hebben,
    // zodat herhaalde webhooks voor dezelfde call geen dubbele punten geven.
    const previous = await prisma.call.findUnique({ where: { callId } });
    const autoProject = officeHistory || previous?.projectId
      ? null
      : await findAutoProjectForCall({ mauticContactId, contactNumber });

    // Opslaan of bijwerken in database
    const call = await prisma.call.upsert({
      where: { callId },
      update: {
        status,
        reason,
        mauticContactId,
        contactName: officeHistory ? previous?.contactName || contactName : contactName,
        ...(autoProject ? { projectId: autoProject.id } : {}),
        points: officeHistory ? previous?.points ?? 0 : points,
        updatedAt: new Date(),
      },
      create: {
        callId,
        timestamp,
        status,
        reason,
        direction,
        callerNumber,
        callerName,
        destinationNumber,
        destinationUser,
        mauticContactId,
        contactName,
        projectId: autoProject?.id,
        points,
      },
      include: {
        project: { select: { id: true, name: true, status: true } },
      },
    });

    // Voed Mautic's scoring met het telefoonsignaal — alleen wanneer de call net
    // op "ended" komt en er punten zijn, en alleen de eerste keer voor deze call.
    const alreadyEnded = previous?.status === "ended";
    if (status === "ended" && !alreadyEnded && mauticContactId && points > 0) {
      try {
        await addContactPoints(mauticContactId, points);
      } catch (error) {
        console.error("Kon call-punten niet naar Mautic schrijven:", error);
      }
    }

    // Push event naar alle verbonden SSE clients
    const eventType =
      status === "ended" ? "call-ended" : "call-ringing";

    const callEvent: CallEvent = {
      type: eventType as CallEvent["type"],
      data: {
        id: call.id,
        callId,
        timestamp: timestamp.toISOString(),
        status,
        reason: reason || undefined,
        direction,
        callerNumber,
        callerName: callerName || undefined,
        destinationNumber,
        destinationUser: destinationUser || undefined,
        mauticContactId: mauticContactId || undefined,
        contactName: contactName || undefined,
        contactFound,
        projectId: call.project?.id,
        projectName: call.project?.name,
        projectStatus: call.project?.status,
      },
    };

    callEmitter.emit(callEvent);

    return NextResponse.json({
      success: true,
      officeHistory,
      mauticContactId,
      callId: call.id,
      contactFound,
      contactName,
      projectId: call.project?.id || null,
      projectName: call.project?.name || null,
      eventType,
      connections: callEmitter.connectionCount,
    });
  } catch (error) {
    console.error("Webhook verwerking mislukt:", error);
    return NextResponse.json(
      { error: "Interne serverfout" },
      { status: 500 }
    );
  }
}
