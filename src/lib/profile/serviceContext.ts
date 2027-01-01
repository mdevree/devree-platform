import {
  currentSearch,
  lastingPreferences,
  searchMemory,
} from "./searchMemory";
import { purchaseChecks, signingReason } from "../office/buyer";
import { searchFeedback } from "./searchFeedback";
import {
  serviceMail,
  relevantMeeting,
  reviewContactRequest,
  mailSelection,
  serviceAgenda,
  officeSummary,
  mentions,
} from "./serviceHistory";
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

export async function history(id: number) {
  const rows: Awaited<ReturnType<typeof getMauticNotesPage>>["notes"] = [];
  let start = 0;
  for (let i = 0; i < 8; i++) {
    const page = await getMauticNotesPage(id, start);
    // Mautic can omit lead.id on the contact-scoped notes endpoint.
    if (
      page.notes.some((n) => {
        const ref = typeof n.lead === "object" ? n.lead?.id : n.lead;
        return ref != null && Number(ref) !== id;
      })
    )
      throw new Hold("De mailhistorie hoort niet eenduidig bij deze relatie.");
    rows.push(...page.notes);
    if (page.nextStart === null) {
      if (new Set(rows.map((n) => n.id)).size !== rows.length) break;
      return {
        notes: rows.sort(
          (a, b) =>
            +new Date(b.dateTime) - +new Date(a.dateTime) || b.id - a.id,
        ),
      };
    }
    if (page.nextStart <= start) break;
    start = page.nextStart;
  }
  throw new Hold("Controleer de onvolledige contacthistorie.");
}

// Rebuild across channels. The live sources stay authoritative. No transcript or profile snapshot in the queue.
export async function serviceContext(
  id: number,
  emailHash: Destination,
  topics: string[],
  now: Date,
  pref?: Preference | null,
  received?: Date,
  suggestPages = true,
) {
  const buyer = (await purchaseChecks([id], now)).get(id);
  if (buyer) throw new Hold(buyer);
  const c = await identity(id, emailHash);
  const since = new Date(+now - 90 * DAY);
  const ai = readProfile(c.aiProfile),
    zoek = readProfile(c.zoekerData);
  const links = await prisma.realworksSearcher.findMany({
    where: { mauticContactId: id, type: "BUYING", status: "LOPEND" },
    select: { searcherId: true, relationSystemId: true, lastSyncedAt: true },
    take: 2,
  });
  const active = currentSearch(zoek, links, c.realworksSystemId, now);
  const start = active?.start ?? since;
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
    searchHistory,
    localWishes,
    earlierChannels,
    olderDrafts,
    archiveSignals,
  ] = await Promise.all([
    prisma.waMessage.findMany({
      where: {
        conversation: { mauticContactId: id },
        createdAt: { gte: since },
        OR: [{ deliveryStatus: null }, { deliveryStatus: { not: "FAILED" } }],
      },
      select: { direction: true, createdAt: true, body: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      // Check every incoming message in the current window for a stop signal;
      // only a bounded selection is exposed in the editor facts below.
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
      select: {
        agbegin: true,
        agtype: true,
        aglocation: true,
        agstatus: true,
        mauticContactId: true,
      },
      orderBy: [{ agbegin: "desc" }, { id: "desc" }],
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
    history(id),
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
    prisma.officeReview.findMany({
      where: {
        contactId: id,
        kind: "zoekadvies",
        state: "verzonden",
        updatedAt: { gte: start, lte: now },
      },
      select: { updatedAt: true, title: true, body: true, sourceKey: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    }),
    prisma.appSetting.findUnique({
      where: { key: "wa_preferences:" + id },
      select: { value: true },
    }),
    // Only timestamps for channel behaviour. Old conversations never go to the editor.
    prisma.$queryRaw<
      { channel: "WhatsApp" | "Bellen"; at: Date }[]
    >`SELECT 'WhatsApp' channel, m.createdAt AS \`at\` FROM wa_messages m JOIN wa_conversations w ON w.id=m.conversationId
      WHERE w.mauticContactId=${id} AND m.direction='INBOUND' AND m.createdAt<${since} AND (m.deliveryStatus IS NULL OR m.deliveryStatus<>'FAILED') AND CHAR_LENGTH(TRIM(m.body))>=5 AND m.body<>'[media bericht]'
      UNION ALL SELECT 'Bellen',timestamp FROM calls WHERE mauticContactId=${id} AND direction='inbound' AND reason IN ('completed','answered') AND timestamp<${since}`,
    prisma.followUpDraft.aggregate({
      where: { mauticContactId: id, sentAt: { lt: since } },
      _max: { sentAt: true },
      _count: { id: true },
    }),
    // Retrieve only matching historic service/stop statements for local checks.
    prisma.waMessage.findMany({
      where: {
        conversation: { mauticContactId: id },
        direction: "INBOUND",
        createdAt: { lt: since },
        AND: [
          {
            OR: [
              { deliveryStatus: null },
              { deliveryStatus: { not: "FAILED" } },
            ],
          },
          {
            OR: [
              "contact",
              "mailen",
              "bellen",
              "appen",
              "met rust",
              "benaderen",
              "afmeld",
              "uitschrij",
              "gekocht",
              "gevonden",
              "geslaagd",
              "zoek",
              "looking",
              "bought",
              "unsubscribe",
            ].map((contains) => ({ body: { contains } })),
          },
        ],
      },
      select: { body: true, direction: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);
  const mailHistory = serviceMail(notes.notes, c.email, new Date(0));
  const knownMail = new Set(
    mailHistory.filter((m) => m.direction !== "onbekend").map((m) => m.id),
  );
  if (
    holds.some((r) => r.state === "rust" || r.kind === "pause") ||
    messages.some((m) => m.direction === "INBOUND" && generalPause(m.body)) ||
    archiveSignals.some((m) => generalPause(m.body)) ||
    notes.notes.some((n) => !knownMail.has(n.id) && generalPause(n.text)) ||
    mailHistory.some(
      (m) => m.direction === "ontvangen" && generalPause(m.text),
    ) ||
    progress?.title.includes("contactverzoek")
  )
    throw new Hold("Controleer het verzoek om contact of de rustperiode.");
  const wishes = lastingPreferences(
    zoek,
    ai,
    (localWishes?.value as { events?: unknown } | null)?.events,
    now,
  );
  const memory = searchMemory({
    active,
    ai,
    now,
    mail: mailHistory,
    wishes,
    motivation: c.aiHousingMotivation,
    budget: c.aiBudgetIndication,
    reason: c.aiCurrentSituation,
  });
  const olderAdvice = searchHistory.filter((r) => r.updatedAt < since);
  const hints = {
    zoekverleden: memory.summary,
    ...memory.checks,
    eerdereOpvolging: olderDrafts._count.id
      ? { aantal: olderDrafts._count.id, laatste: olderDrafts._max.sentAt }
      : undefined,
    eerdereZoekadviezen: olderAdvice.length
      ? {
          aantal: olderAdvice.length,
          laatste: olderAdvice[0].updatedAt,
          onderwerpen: [
            ...new Set(olderAdvice.map((r) => r.title.split(" · ")[0])),
          ].slice(0, 5),
        }
      : undefined,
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
  const correspondence = mailHistory.filter(
    (m) => m.at >= since && m.at <= now,
  );
  const feedback = searchFeedback({
    now,
    profile: ai,
    motivation: c.aiHousingMotivation,
    mail: mailHistory,
    searchStart: active?.start,
    notes: notes.notes,
    messages: [...messages, ...archiveSignals],
    calls,
    history: searchHistory,
  });
  const replyText = (t: Date, channel: string, text: string) => {
    const f = feedback.bevestigd;
    return f && f.kanaal === channel && +t === +f.datum
      ? clean(text, 180)
      : relevant(text);
  };
  const timeline = serviceAgenda(meetings, now);
  // Includes appointments matched by verified Realworks relation even when the Mautic FK is missing.
  if (
    [...timeline.past, ...timeline.future].some(
      (a) =>
        a.agtype === "Tekenen koper(s)" &&
        a.agstatus === "Definitief" &&
        !a.mauticContactId,
    )
  )
    throw new Hold(signingReason);
  if (feedback.controle) throw new Hold(feedback.controle);
  const inboundMail = correspondence.filter((m) => m.direction === "ontvangen");
  const mail = mailSelection(correspondence).map((m) => ({
    datum: m.at,
    richting: m.direction,
    tekst:
      m.direction === "ontvangen"
        ? replyText(m.at, "E-mail", m.text)
        : relevant(m.text),
  }));
  if (received && topics.length) {
    if (
      holds.some((r) => r.kind === "promise" || r.kind === "wait") ||
      tasks.some((t) =>
        /\b(?:terugbellen|terugbelverzoek|terugkoppeling|belafspraak)\b/i.test(
          t.title,
        ),
      )
    )
      throw new Hold(
        "Er is al een afspraak of terugbeltaak. Volg eerst die afspraak op.",
      );
    if (
      searchHistory.some((s) => s.updatedAt >= received) ||
      sent.some((d) => d.sentAt && d.sentAt >= received)
    )
      throw new Hold(
        "Er is na deze aanvraag al een opvolging verstuurd. Controleer het eerdere bericht.",
      );
  }
  if (received) {
    if (
      inboundMail.some((m) => reviewContactRequest(m.text)) ||
      messages.some(
        (m) => m.direction === "INBOUND" && reviewContactRequest(m.body),
      )
    )
      throw new Hold(
        "Controleer het contactverzoek in de ontvangen mail of WhatsApp en voor welke woning het geldt.",
      );
    const next = relevantMeeting(timeline.future, topics);
    if (next)
      throw new Hold(
        next.agstatus === "Definitief"
          ? "Er staat al een relevante afspraak in de agenda. Stem de opvolging daarop af."
          : "Controleer de nog onbevestigde afspraak voordat u over deze aanvraag mailt.",
      );
    if (
      projects.some(
        (p) =>
          p.projectStatus &&
          !["LEAD", "AFGEROND", "GEANNULEERD", "GEPASSEERD"].includes(
            p.projectStatus,
          ),
      )
    )
      throw new Hold(
        "Controleer de lopende aankoopbegeleiding voordat u deze aanvraag opvolgt.",
      );
    if (
      correspondence.some((m) => m.direction === "onbekend" && m.at >= received)
    )
      throw new Hold(
        "Controleer de afzender en inhoud van de mail na de aanvraag.",
      );
    if (
      [
        ...correspondence
          .filter((m) => m.at >= received)
          .map((m) => m.subject + " " + m.text),
        ...messages.filter((m) => m.createdAt >= received).map((m) => m.body),
        ...timeline.past
          .filter((a) => a.agbegin! >= received)
          .map((a) => a.aglocation || ""),
      ].some((t) => topics.some((topic) => mentions(t, topic)))
    )
      throw new Hold(
        "Na de aanvraag kwam hetzelfde adres terug in de mail, WhatsApp of agenda. Controleer eerst wat al is afgesproken.",
      );
  }
  const advice = advise(
    {
      calls,
      messages,
      earlier: [
        ...earlierChannels,
        ...mailHistory
          .filter((m) => m.direction === "ontvangen" && m.at < since)
          .map((m) => ({ channel: "E-mail" as const, at: m.at })),
      ],
      notes: inboundMail.map((m) => ({
        text: "Email ontvangen",
        dateTime: m.at.toISOString(),
      })),
      incomingMail: inboundMail[0]?.text,
      confirmed: verified
        .map((r) => conceptView(r.note)?.parts.next || "")
        .filter(Boolean)
        .slice(0, 1),
    },
    typeof emailHash === "string" ? "E-mail" : "WhatsApp",
    pref,
  );
  advice.adviceReason += officeSummary(correspondence, timeline);
  const lastChecked =
    active && c.email && c.realworksSystemId
      ? searchHistory.find(
          (h) =>
            h.sourceKey ===
            "zoekcheck/" +
              id +
              "/" +
              active.id +
              "/" +
              digest([c.realworksSystemId, emailDigest(c.email!)]),
        )
      : undefined;
  const greeting = lastChecked?.body.split("\n")[0];
  const facts = {
    aanspreekvorm:
      greeting &&
      /^Geachte (?:mevrouw|heer) [\p{L} .’'-]{1,70},$/u.test(greeting)
        ? greeting
        : undefined,
    wensen: wishes.values,
    controleWoonwensen: wishes.conflict
      ? "Woonwensen verschillen in Mautic. Controleer de bron."
      : undefined,
    zoekopvolging: feedback,
    eerdereZoekadviezen: searchHistory
      .filter(
        (s) =>
          s.updatedAt >= since &&
          +s.updatedAt !== Number(feedback.reactie?.verzonden),
      )
      .slice(0, 3)
      .map((s) => ({
        datum: s.updatedAt,
        aanleiding: s.title.split(" · ")[0],
        kanaal: s.title.split(" · ").at(-1),
      })),
    profielTerControle: hints,
    zoekafspraak: progress?.lines,
    telefoon: verified
      .map((r) => ({
        datum: r.happened,
        wens: clean(conceptView(r.note)?.wish),
      }))
      .filter((r) => r.wens),
    contactmomenten: calls.slice(0, 3),
    agenda: timeline.agenda,
    aankoopdossiers: projects,
    berichten: messages.slice(0, 6).map((m) => ({
      datum: m.createdAt,
      richting: m.direction,
      tekst:
        m.direction === "INBOUND"
          ? replyText(m.createdAt, "WhatsApp", m.body)
          : relevant(m.body),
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
    ...mail
      .filter((m) => m.richting === "ontvangen" && m.tekst)
      .map((m) => m.tekst),
    ...facts.telefoon.map((r) => r.wens),
    ...facts.berichten
      .filter((m) => m.richting === "INBOUND")
      .map((m) => m.tekst),
  ];
  const resources =
    suggestPages && typeof emailHash === "string"
      ? await replyResources(
          { mauticContactId: id, conversationId: null },
          inbound,
        ).catch(() => null)
      : null;
  const shared = [
    ...notes.notes.map((n) => n.text),
    ...messages.map((m) => m.body),
    ...sent.map((s) => s.body),
  ].join("\n");
  const pages =
    resources?.pages
      .filter(
        (p) =>
          p.information &&
          !shared.includes(p.url) &&
          !JSON.stringify(facts).includes(p.url),
      )
      .slice(0, 6) ?? [];
  const hash = digest([
    facts,
    advice,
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
  // Only for the human reviewer. No new trigger, preference, last contact or customer text.
  try {
    const [mailHint] = await prisma.$queryRaw<
      { repeated_content: number | bigint }[]
    >`SELECT repeated_content FROM dv_mail_followup WHERE contact_id=${id}`;
    if (Number(mailHint?.repeated_content) === 1) {
      advice.adviceReason +=
        " Mogelijk zijn op verschillende dagen inhoudelijke links uit e-mails bekeken. Vraag bij passend contact waar behoefte aan is. Dit is geen reactie of kanaalvoorkeur.";
    }
  } catch {
    console.error("Aanvullende Mautic-mailmeting niet beschikbaar");
  }
  return {
    hash,
    // Use the source timestamps before display filtering or truncation.
    attempts: [
      ...calls
        .filter(
          (c) =>
            c.direction === "outbound" &&
            !["completed", "answered"].includes(c.reason || ""),
        )
        .map((c) => ({ at: +c.timestamp, channel: "tel" })),
      ...messages
        .filter((m) => m.direction === "OUTBOUND")
        .map((m) => ({ at: +m.createdAt, channel: "wa" })),
    ],
    lastContactAt: Math.max(
      0,
      ...correspondence.map((m) => +m.at),
      ...messages
        .filter((m) => m.direction !== "OUTBOUND")
        .map((m) => +m.createdAt),
      ...calls
        .filter(
          (c) =>
            c.direction !== "outbound" ||
            ["completed", "answered"].includes(c.reason || ""),
        )
        .map((c) => +c.timestamp),
      ...meetings.map((a) => Number(a.agbegin)),
      ...forms.map((f) => +f.occurredAt),
      ...sent.map((d) => Number(d.sentAt)),
      ...notes.notes.map((n) => Date.parse(n.dateTime)),
    ),
    advice,
    searchId: active?.id,
    rejected: memory.rejected,
    recipient: c.email,
    name: [c.firstname, c.lastname].filter(Boolean).join(" "),
    facts,
    pages,
    systemId: c.realworksSystemId,
    code: c.realworksCode,
  };
}
