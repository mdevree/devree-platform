import { searchContactByPhone } from "../mautic";
import { advise, type Preference } from "../office/channel";
import { toWhatsAppJid } from "../phone";
import { prisma } from "../prisma";
import {
  getMauticNotesPage,
  exactMauticContacts,
  mapMauticContactFull,
  newsletterMautic,
  verifyViewingRelation,
} from "../mautic";
import { loadProgress } from "./loadProgress";
import { readProfile } from "./preserve";
import { conceptView } from "./review";
import { generalPause } from "../office/hold";
import { digest, DAY, emailDigest } from "../office/moveRules";
import { replyResources } from "../whatsappRecommendationContext";

export class Hold extends Error {}
type Destination = string | { phone: string };
export async function identity(id: number, emailHash: Destination) {
  const { contact } = await newsletterMautic<{
    contact: Record<string, unknown>;
  }>("/api/contacts/" + id);
  const c = mapMauticContactFull(contact);
  if (c.id !== id) throw new Hold("Contact niet bevestigd.");
  if (typeof emailHash !== "string") {
    const jid = toWhatsAppJid(emailHash.phone);
    if (!jid || ![c.mobile, c.phone].some((v) => v && toWhatsAppJid(v) === jid))
      throw new Hold("WhatsApp-ontvanger wijkt af van het profiel.");
    const [unique, conflict] = await Promise.all([
      searchContactByPhone(emailHash.phone, true),
      prisma.waConversation.findFirst({
        where: { waPhone: jid, mauticContactId: { not: id } },
        select: { id: true },
      }),
    ]);
    if (unique?.id !== id || conflict)
      throw new Hold(
        "Controleer het WhatsApp-nummer en de gekoppelde relatie.",
      );
  } else {
    if (
      c.id !== id ||
      !c.email ||
      emailDigest(c.email) !== emailHash ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(c.email)
    )
      throw new Hold("Controleer het e-mailadres in Mautic.");
    const hits = await exactMauticContacts("email", c.email.trim());
    if (hits.length !== 1 || Number(hits[0].id) !== id)
      throw new Hold("Controleer een mogelijk gedeeld e-mailadres.");
  }
  if (!Array.isArray(contact.doNotContact) || contact.doNotContact.length)
    throw new Hold("Controleer de contactblokkade in Mautic.");
  if (c.realworksCode || c.realworksSystemId)
    await verifyViewingRelation(c.realworksCode, c.realworksSystemId, id, true);
  return { ...c, email: c.email || "" };
}
const clean = (value: unknown, max = 300) =>
  String(value ?? "")
    .replace(/<[^>]*>|https?:\/\/\S+|\S+@\S+|(?:\+?\d[ -]?){8,}/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const snippet = (value: unknown) =>
  value ? clean(JSON.stringify(value), 400) : undefined;

// Rebuild across channels. The live sources stay authoritative. No transcript or profile snapshot in the queue.
export async function serviceContext(
  id: number,
  emailHash: Destination,
  topics: string[],
  now: Date,
  pref?: Preference | null,
) {
  const c = await identity(id, emailHash);
  const since = new Date(+now - 90 * DAY);
  const [
    messages,
    meetings,
    calls,
    verified,
    tasks,
    holds,
    projects,
    notes,
    progress,
    sent,
    forms,
  ] = await Promise.all([
    prisma.waMessage.findMany({
      where: {
        conversation: { mauticContactId: id },
        createdAt: { gte: since },
        OR: [{ deliveryStatus: null }, { deliveryStatus: { not: "FAILED" } }],
      },
      select: { direction: true, createdAt: true, body: true },
      orderBy: { createdAt: "desc" },
      take: 16,
    }),
    prisma.agendaAfspraak.findMany({
      where: {
        OR: [
          { mauticContactId: id },
          ...(c.realworksCode
            ? [{ mauticContactId: null, agrcode: c.realworksCode }]
            : []),
          ...(c.realworksSystemId
            ? [
                {
                  mauticContactId: null,
                  relationRelationid: c.realworksSystemId,
                },
              ]
            : []),
        ],
        agbegin: { gte: since },
        AND: [{ OR: [{ aginactive: false }, { aginactive: null }] }],
      },
      select: { agbegin: true, agtype: true, aglocation: true },
      orderBy: { agbegin: "desc" },
      take: 12,
    }),
    prisma.call.findMany({
      where: { mauticContactId: id, timestamp: { gte: since } },
      orderBy: { timestamp: "desc" },
      select: { timestamp: true, direction: true, status: true, reason: true },
      take: 8,
    }),
    prisma.$queryRaw<
      { happened: Date; note: string }[]
    >`SELECT r.happened,n.note FROM dv_reviewed_calls r JOIN pbx_events p ON p.id=CONCAT('spraak/201/v1/',r.call_ref) JOIN calls c ON c.id=p.callId JOIN call_notes n ON n.id=CONCAT(c.id,'-note') WHERE r.contact_id=${id} AND r.needs_check=0 ORDER BY r.happened DESC LIMIT 3`,
    prisma.task.findMany({
      where: { contactId: id, status: { in: ["open", "bezig"] } },
      select: { title: true, status: true },
      orderBy: { id: "asc" },
      take: 12,
    }),
    prisma.officeReview.findMany({
      where: {
        contactId: id,
        state: { in: ["rust", "wachten", "controle", "open", "goedgekeurd"] },
      },
      select: { kind: true, state: true, title: true, version: true },
      orderBy: { id: "asc" },
    }),
    prisma.project.findMany({
      where: {
        type: "AANKOOP",
        OR: [
          { mauticContactId: id },
          { contacts: { some: { mauticContactId: id } } },
        ],
      },
      select: { status: true, projectStatus: true },
      orderBy: { id: "asc" },
    }),
    getMauticNotesPage(id),
    loadProgress(id),
    prisma.followUpDraft.findMany({
      where: { mauticContactId: id, sentAt: { gte: since } },
      select: { sentAt: true, body: true },
      orderBy: { sentAt: "desc" },
      take: 5,
    }),
    prisma.mauticEvent.findMany({
      where: {
        mauticContactId: id,
        eventType: "form.submit",
        occurredAt: { gte: since },
      },
      select: { occurredAt: true },
      orderBy: { occurredAt: "desc" },
      take: 4,
    }),
  ]);
  if (
    holds.some((r) => r.state === "rust" || r.kind === "pause") ||
    messages.some((m) => m.direction === "INBOUND" && generalPause(m.body)) ||
    notes.notes.some((n) => generalPause(n.text)) ||
    progress?.title.includes("contactverzoek")
  )
    throw new Hold("Controleer het verzoek om contact of de rustperiode.");
  const ai = readProfile(c.aiProfile),
    zoek = readProfile(c.zoekerData);
  const hints = {
    buurt: snippet(ai.buurt_wensen),
    wonen: clean(c.aiLifestylePreference),
    vragen: snippet(ai.vragen_gesteld),
    beloftes: snippet(ai.beloftes),
    verstuurd: snippet(ai.verzonden_materiaal),
  };
  const relevant = (value: string) =>
    clean(value, 2600)
      .split(/(?<=[.!?])\s+/)
      .filter(
        (s) =>
          /\b(?:won\w*|zoek\w*|kamer\w*|tuin|OV|metro|station|wijk|bezicht\w*|parkeren|buitenruimte|aankoop\w*|buurt\w*|gelukt|afspraak|verhuis\w*|meld\w*|trappen|lift)\b/i.test(
            s,
          ) &&
          !/\b(?:scheiding|operatie|inkomen|ziek\w*|overleden|beperking|salaris|lening|hypotheek|medisch\w*)\b|€/.test(
            s.toLowerCase(),
          ),
      )
      .join(" ")
      .slice(0, 360);
  const mail = notes.notes
    .filter(
      (n) =>
        +new Date(n.dateTime) >= +since &&
        (n as { type?: string }).type === "email",
    )
    .map((n) => ({ datum: n.dateTime, tekst: relevant(n.text) }))
    .slice(0, 3);
  const advice = advise(
    {
      calls,
      messages,
      notes: notes.notes.filter((n) => +new Date(n.dateTime) >= +since),
      confirmed: verified
        .map((r) => conceptView(r.note)?.parts.next || "")
        .filter(Boolean)
        .slice(0, 1),
    },
    typeof emailHash === "string" ? "E-mail" : "WhatsApp",
    pref,
  );
  const facts = {
    wensen: snippet(zoek.activePersonalPreferences),
    profielTerControle: hints,
    zoekafspraak: progress?.lines,
    telefoon: verified
      .map((r) => ({
        datum: r.happened,
        wens: clean(conceptView(r.note)?.wish),
      }))
      .filter((r) => r.wens),
    contactmomenten: calls.slice(0, 3),
    agenda: meetings.map((r) => ({ datum: r.agbegin, soort: r.agtype })),
    aankoopdossiers: projects,
    berichten: messages.slice(0, 6).map((m) => ({
      datum: m.createdAt,
      richting: m.direction,
      tekst: relevant(m.body),
    })),
    mail,
    eerderVerstuurd: sent.slice(0, 3).map((m) => ({
      datum: m.sentAt,
      tekst: relevant(m.body),
    })),
    formulieren: forms,
    openstaand: [...tasks, ...holds]
      .map((r) => relevant(r.title))
      .filter(Boolean)
      .slice(0, 6),
  };
  const inbound = [
    ...topics,
    hints.wonen,
    ...facts.telefoon.map((r) => r.wens),
    ...facts.berichten
      .filter((m) => m.richting === "INBOUND")
      .map((m) => m.tekst),
  ];
  const resources =
    typeof emailHash === "string"
      ? await replyResources(
          { mauticContactId: id, conversationId: null },
          inbound,
        ).catch(() => null)
      : null;
  const pages =
    resources?.pages
      .filter((p) => p.information && !JSON.stringify(facts).includes(p.url))
      .slice(0, 6) ?? [];
  const hash = digest([
    facts,
    c.email,
    c.firstname,
    c.lastname,
    c.aiProfile,
    c.zoekerData,
    c.bezichtigingNotities,
    meetings,
    notes.notes.map((n) => [n.id, n.dateTime, digest(n.text)]),
    messages,
    holds,
    tasks,
    calls,
    sent,
  ]);
  return {
    hash,
    advice,
    recipient: c.email,
    name: [c.firstname, c.lastname].filter(Boolean).join(" "),
    facts,
    pages,
    systemId: c.realworksSystemId,
    code: c.realworksCode,
  };
}
