import { registerQuestion, staffCaller } from "@/lib/pbx/terugvraag";
import { ringing } from "@/lib/profile/briefing";
import { endPrefix } from "@/lib/pbx/spraakPair";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { searchContactByPhone } from "@/lib/mautic";
import { getContactNumber } from "@/lib/phone";
import { persistVoysCall } from "@/lib/voysCallState";
import { officeCallKey } from "@/lib/officeCall";
import { callEmitter, type CallEvent } from "@/lib/callStream";
import { findAutoProjectForCall } from "@/lib/callProjects";

/**
 * POST /api/calls/webhook
 * Ontvangt call data van n8n (Voys webhook doorgestuurd)
 * Verwerkt alle statussen: ringing, in-progress, ended
 */
export async function POST(request: NextRequest) {
  let provisional: CallEvent | undefined;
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
    const timestamp = data.timestamp ? new Date(data.timestamp) : new Date();
    const status = data.status || "unknown";
    const reason = data.reason || null;
    const direction = data.direction || "inbound";
    const callerNumber = data.caller?.number || data.caller_number || "";
    const callerName = data.caller?.name || data.caller_name || null;
    const destinationNumber =
      data.destination?.number || data.destination_number || "";
    const destinationUser =
      data.destination?.target?.user_emails?.[0] ||
      data.destinationUser ||
      null;

    if (
      typeof callId !== "string" ||
      callId.toLowerCase().startsWith("pbxspraak-") ||
      !/^[A-Za-z0-9._:-]{1,150}$/.test(callId) ||
      !Number.isFinite(timestamp.getTime())
    ) {
      return NextResponse.json(
        { error: "Ongeldig gespreks-ID of tijdstip" },
        { status: 400 },
      );
    }

    // Bepaal contactnummer
    const contactNumber = getContactNumber(
      direction,
      callerNumber,
      destinationNumber,
    );

    const routeKey = officeCallKey(direction, callerNumber, destinationNumber);
    const officeHistory = Boolean(
      routeKey &&
        (
          await prisma.appSetting.findUnique({
            where: { key: routeKey },
            select: { value: true },
          })
        )?.value === true,
    );

    // Give authenticated desk sessions a head start. No identity in this event.
    if (status === "ended") ringing.finish(callId);
    if (
      process.env.N8N_WEBHOOK_SECRET &&
      direction === "inbound" &&
      !officeHistory &&
      (status === "created" || status === "ringing") &&
      data.timestamp &&
      routeKey
    ) {
      const early = {
        callId,
        callerNumber,
        destinationNumber,
        timestamp: timestamp.toISOString(),
      };
      const prior = await prisma.call.findUnique({
        where: { callId },
        select: { status: true },
      });
      if (
        (!prior || prior.status === "created" || prior.status === "unknown") &&
        ringing.start(early)
      ) {
        provisional = {
          type: "call-preview",
          data: { ...early, direction, status: "ringing", contactFound: false },
        };
        callEmitter.emit(provisional);
      }
    }

    // Zoek contact in Mautic
    let mauticContactId: number | null = null;
    let contactName: string | null = officeHistory ? "Kantoorhistorie" : null;

    let lookupFailed = false;
    if (contactNumber && !officeHistory) {
      try {
        const contact = await searchContactByPhone(contactNumber, true);
        if (contact) {
          mauticContactId = contact.id;
          contactName =
            `${contact.firstname} ${contact.lastname}`.trim() || null;
        }
      } catch (error) {
        console.error("Mautic zoekfout:", error);
        lookupFailed = true;
      }
    }

    const previous = await prisma.call.findUnique({
      where: { callId },
      select: { projectId: true },
    });
    const autoProject =
      officeHistory || lookupFailed || previous?.projectId
        ? null
        : await findAutoProjectForCall({ mauticContactId, contactNumber });
    const { call, ignored, lookupPending } = await persistVoysCall(
      {
        callId,
        timestamp,
        status,
        reason,
        direction,
        callerNumber,
        callerName,
        destinationNumber,
        destinationUser,
      },
      officeHistory,
      mauticContactId,
      contactName,
      autoProject?.id ?? null,
      lookupFailed,
    );
    // A retry can arrive well after hangup. Use the original Voys event time
    // for matching, never the retry time or a later contact edit.
    if (
      !ignored &&
      status === "ended" &&
      ["completed", "answered"].includes(reason || "")
    ) {
      try {
        await prisma.pbxEvent.upsert({
          where: { id: endPrefix + call.id },
          update: {},
          create: {
            id: endPrefix + call.id,
            callId: call.id,
            createdAt: data.timestamp ? timestamp : call.updatedAt,
          },
        });
      } catch {
        console.warn("Eindtijd Voys ontbreekt voor persoonlijke weergave");
      }
    }
    if (!ignored && !lookupPending && !officeHistory && process.env.N8N_WEBHOOK_SECRET &&
        status==="ended" && direction==="outbound" && ["completed","answered"].includes(reason||"") &&
        call.mauticContactId && data.timestamp) {
      try {
        const who=staffCaller(data.caller);
        if(who)await registerQuestion(prisma,call,who.ext,who.email);
        else if(data.caller?.account_number==="404" && data.caller?.user_numbers?.length===0)
          await prisma.pbxEvent.createMany({data:[{id:"trunk404/"+call.id,callId:call.id}],skipDuplicates:true});
      } catch {
        console.warn("Terugbelcontrole niet bevestigd");
      }
    }
    if (lookupPending) {
      return NextResponse.json(
        { error: "Gesprek bewaard, klantcontrole tijdelijk niet beschikbaar" },
        { status: 503 },
      );
    }
    mauticContactId = call.mauticContactId;
    contactName = call.contactName;
    const contactFound = mauticContactId !== null;

    // Push event naar alle verbonden SSE clients
    const eventType = call.status === "ended" ? "call-ended" : "call-ringing";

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

    if (!ignored) {
      callEmitter.emit(callEvent);
      provisional = undefined;
    }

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
    return NextResponse.json({ error: "Interne serverfout" }, { status: 500 });
  } finally {
    if (provisional) {
      ringing.finish(provisional.data.callId);
      callEmitter.emit({ ...provisional, type: "call-withdraw" });
    }
  }
}
