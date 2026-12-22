import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { automaticNote, isRealSpeech, speechAccess, speechLinks } from "@/lib/pbx/spraakView";

function isAuthorized(request: NextRequest, session: unknown): boolean {
  if (session) return true;
  const webhookSecret = request.headers.get("x-webhook-secret");
  return (
    !!process.env.N8N_WEBHOOK_SECRET &&
    webhookSecret === process.env.N8N_WEBHOOK_SECRET
  );
}

async function findCall(id: string) {
  // Probeer eerst op interne id, dan op Voys callId
  return await prisma.call.findFirst({
    where: { OR: [{ id }, { callId: id }] },
    include: { project: true },
  });
}

/**
 * GET /api/calls/[id]/notes
 * Haal alle notities op van een gesprek
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!isAuthorized(request, session)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const call = await findCall(id);
  const notFound = () => NextResponse.json({ error: "Gesprek niet gevonden" }, { status: 404 });
  if (!call) return notFound();

  const webhook = !!process.env.N8N_WEBHOOK_SECRET &&
    request.headers.get("x-webhook-secret") === process.env.N8N_WEBHOOK_SECRET;
  const telephoneView = !webhook && request.nextUrl.searchParams.get("weergave") === "telefonie";
  const privateView = telephoneView && request.nextUrl.searchParams.get("prive") === "1";
  const isPbx = call.id.startsWith("pbxspraak-");
  const { owner, shared } = isPbx || telephoneView
    ? await speechAccess(session?.user?.id, telephoneView)
    : { owner: null, shared: null };
  const ownsCall = owner !== null && call.destinationUser === owner;
  let automatic201 = null;
  if (shared && !privateView) {
    const source = isPbx ? call : (await speechLinks(shared, call.id)).get(call.id);
    if (source) automatic201 = await automaticNote(source, shared);
  }
  if (isPbx && !ownsCall) {
    if (!automatic201) return notFound();
    return NextResponse.json({ notes: [], automatic201, readOnly201: true },
      { headers: { "Cache-Control": "private, no-store" } });
  }

  const notes = await prisma.callNote.findMany({
    where: {
      callId: call.id,
      ...(telephoneView && isPbx && owner && isRealSpeech(call, owner) &&
        (shared || privateView) ? { NOT: { id: call.id + "-note" } } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ notes, ...(automatic201 ? { automatic201 } : {}) },
    { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * POST /api/calls/[id]/notes
 * Maak een nieuwe notitie aan en roep de webhook aan
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!isAuthorized(request, session)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const { note, requestId } = await request.json();
  if (requestId !== undefined && (!session?.user?.id || typeof requestId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) {
    return NextResponse.json({ error: "Ongeldige notitiereferentie" }, { status: 400 });
  }

  if (typeof note !== "string" || !note.trim()) {
    return NextResponse.json({ error: "Notitie mag niet leeg zijn" }, { status: 400 });
  }

  // Zoek call op interne id OF Voys callId
  const call = await findCall(id);

  if (!call || (call.id.startsWith("pbxspraak-") && (!session?.user?.id ||
    session.user.id!==process.env.WEBPHONE_USER_ID ||
    call.destinationUser!=="pbx-owner-"+createHash("sha256").update(session.user.id).digest("hex") ||
    !(await prisma.user.findUnique({where:{id:session.user.id},select:{active:true}}))?.active))) {
    return NextResponse.json({ error: "Gesprek niet gevonden" }, { status: 404 });
  }

  // A retry reuses this note's primary key, including simultaneous requests.
  const noteId = requestId ? "mobile-note-" + createHash("sha256")
    .update(session!.user!.id + ":" + requestId.toLowerCase()).digest("hex") : undefined;
  let callNote;
  try {
    callNote = await prisma.callNote.create({ data: {
      id: noteId, callId: call.id, note: note.trim(),
      createdBy: session?.user?.name || session?.user?.email || "n8n",
    } });
  } catch (error) {
    if (!noteId || !(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
    const existing = await prisma.callNote.findUnique({ where: { id: noteId } });
    if (existing?.callId !== call.id || existing.note !== note.trim()) {
      return NextResponse.json({ error: "Notitiereferentie al gebruikt" }, { status: 409 });
    }
    return NextResponse.json({ success: true, note: existing });
  }

  // Roep webhook aan als geconfigureerd
  const webhookUrl = process.env.CALL_NOTE_WEBHOOK_URL;
  if (webhookUrl && !call.id.startsWith("pbxspraak-")) {
    try {
      await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.N8N_WEBHOOK_SECRET
            ? { "x-webhook-secret": process.env.N8N_WEBHOOK_SECRET }
            : {}),
        },
        body: JSON.stringify({
          noteId: callNote.id,
          callId: call.callId,
          timestamp: call.timestamp,
          direction: call.direction,
          callerNumber: call.callerNumber,
          callerName: call.callerName,
          destinationNumber: call.destinationNumber,
          mauticContactId: call.mauticContactId,
          contactName: call.contactName,
          projectId: call.projectId,
          projectName: call.project?.name || null,
          note: callNote.note,
          createdBy: callNote.createdBy,
          createdAt: callNote.createdAt,
        }),
      });
    } catch (err) {
      // Webhook fout mag notitie niet blokkeren
      console.error("Notitie webhook fout:", err);
    }
  }

  return NextResponse.json({ success: true, note: callNote });
}

/**
 * DELETE /api/calls/[id]/notes
 * Verwijder een notitie (via noteId in body)
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const { noteId } = await request.json();
  if (typeof noteId !== "string" || !noteId) {
    return NextResponse.json({ error: "Ongeldige notitie" }, { status: 400 });
  }

  const call = await findCall(id);
  if (!call || (call.id.startsWith("pbxspraak-") && (!session?.user?.id ||
    session.user.id!==process.env.WEBPHONE_USER_ID ||
    call.destinationUser!=="pbx-owner-"+createHash("sha256").update(session.user.id).digest("hex") ||
    !(await prisma.user.findUnique({where:{id:session.user.id},select:{active:true}}))?.active))) {
    return NextResponse.json({ error: "Gesprek niet gevonden" }, { status: 404 });
  }

  if (call.id.startsWith("pbxspraak-") && noteId === call.id + "-note" &&
    call.destinationUser && isRealSpeech(call, call.destinationUser)) {
    return NextResponse.json({ error: "Automatisch concept is alleen-lezen" }, { status: 403 });
  }

  await prisma.callNote.deleteMany({
    where: { id: noteId, callId: call.id },
  });

  return NextResponse.json({ success: true });
}
