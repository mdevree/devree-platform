import {planViewing,bindViewing} from "./office/viewingCase";
import {Hold} from "./profile/serviceContext";
import {Stale} from "./office/work";
import {heldAppointments} from "./office/hold";
import {logChange} from "./office/audit";
import {evaluateOnce} from "./office/decision";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enrichAgendaAfspraak } from "@/lib/agendaEnrich";
import { isIndividueleBezichtiging } from "./systemDataQuality";
import { normalizePhoneNumber, toWhatsAppJid } from "@/lib/phone";
import { listingBasis } from "./office/supply";
import {digest} from "./office/moveRules";
import { linksIn, officePage } from "./whatsappResourceLinks";
import { replyResources } from "./whatsappRecommendationContext";
import { generateWhatsAppReplySuggestion, selectWhatsAppReplyGenerator } from "./whatsappReplyGenerator";

import { getContact, verifyViewingRelation } from "./mautic";
import { isOriginalViewingConfirmation, readViewingNotes, readNextAppointment } from "./viewingFollowUpContext";

export const BEZICHTIGING_FOLLOWUP_PURPOSE = "bezichtiging_followup";
export const BEZICHTIGING_FOLLOWUP_CREATED_BY = "auto_bezichtiging";
const SETTINGS_KEY = "bezichtiging_followup";
const LAST_RUN_KEY = "bezichtiging_followup_last_run";

export interface BezichtigingFollowUpSettings {
  enabled: boolean;
  minUrenNaBezichtiging: number;
  maxUrenNaBezichtiging: number;
  maxDraftsPerRun: number;
  maxEnrichPerRun: number;
  // Inbound WhatsApp binnen dit aantal uren vóór de bezichtiging telt als
  // lopend gesprek dat een collega al oppakt.
  contactVoorloopUren: number;
  templateBody: string;
  rcodeTracking: boolean;
}

export const DEFAULT_FOLLOWUP_TEMPLATE = `Goedemiddag {naam},

U heeft {dagLabel} de woning {woningTitel} bezichtigd. Wij zijn benieuwd: wat was uw indruk?

Als u wilt, plannen we graag een belafspraak of een tweede bezichtiging in. U kunt de woning hier rustig terugkijken: {woningUrl}

Met vriendelijke groet,
De Vree Makelaardij`;

export const DEFAULT_BEZICHTIGING_FOLLOWUP_SETTINGS: BezichtigingFollowUpSettings = {
  enabled: true,
  minUrenNaBezichtiging: 24,
  maxUrenNaBezichtiging: 14 * 24,
  maxDraftsPerRun: 10,
  maxEnrichPerRun: 5,
  contactVoorloopUren: 48,
  templateBody: DEFAULT_FOLLOWUP_TEMPLATE,
  rcodeTracking: true,
};

export async function getBezichtigingFollowUpSettings(): Promise<BezichtigingFollowUpSettings> {
  const setting = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } }).catch(() => null);
  const value = setting?.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_BEZICHTIGING_FOLLOWUP_SETTINGS };
  }
  return { ...DEFAULT_BEZICHTIGING_FOLLOWUP_SETTINGS, ...(value as Partial<BezichtigingFollowUpSettings>) };
}

export type SkipReason =
  | "andere_opvolging_actief"
  | "afspraak_met_eigen_vervolg"
  | "geen_bezichtiging"
  | "geannuleerd"
  | "buiten_venster"
  | "al_concept_voor_afspraak"
  | "contactidentiteit_beoordelen"
  | "recent_whatsapp_contact"
  | "recent_telefonisch_contact"
  | "recent_email_contact"
  | "contacthistorie_beoordelen"
  | "recent_concept_zelfde_contact"
  | "ai_belafspraak_actief"
  | "realworks_relatie_zonder_mautic_koppeling"
  | "geen_realworks_relatie_of_mautic_koppeling"
  | "geen_telefoonnummer"
  | "geen_woninglink"
  | "vervolgafspraak"
  | "bedenktijd"
  | "geen_concrete_aanleiding"
  | "max_per_run_bereikt";

export interface FollowUpKandidaat {
  afspraakId: string;
  agtype: string | null;
  agbegin: Date | null;
  aginactive: boolean | null;
  agstatus?: string | null;
  heeftRealworksRelatie: boolean;
  mauticContactId: number | null;
  contactTelefoon: string | null;
}

export interface ContactSignals {
  bestaandDraftVoorAfspraak: boolean;
  laatsteWaInboundAt: Date | null;
  laatsteWaTekst?: string;
  laatsteWaOutboundAt: Date | null;
  laatsteAnsweredCallAt: Date | null;
  laatsteEmailSendAt: Date | null;
  anderDraftVoorContactAt: Date | null;
  actieveAiCallJob: boolean;
}

export type FollowUpBeslissing =
  | { maakConcept: true }
  | { maakConcept: false; reason: SkipReason };

export function berekenVenster(now: Date, settings: BezichtigingFollowUpSettings): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - settings.maxUrenNaBezichtiging * 3_600_000),
    to: new Date(now.getTime() - settings.minUrenNaBezichtiging * 3_600_000),
  };
}

export function beslisFollowUp(
  kandidaat: FollowUpKandidaat,
  signals: ContactSignals,
  now: Date,
  settings: BezichtigingFollowUpSettings,
): FollowUpBeslissing {
  if (!isIndividueleBezichtiging(kandidaat.agtype)) return { maakConcept: false, reason: "geen_bezichtiging" };
  if (kandidaat.aginactive || /geannuleerd|vervallen|cancel|reservering|wacht op bevestiging/i.test(kandidaat.agstatus || "")) return { maakConcept: false, reason: "geannuleerd" };

  const bezichtiging = kandidaat.agbegin;
  const venster = berekenVenster(now, settings);
  if (!bezichtiging || bezichtiging < venster.from || bezichtiging > venster.to) {
    return { maakConcept: false, reason: "buiten_venster" };
  }

  if (signals.bestaandDraftVoorAfspraak) return { maakConcept: false, reason: "al_concept_voor_afspraak" };
  if (signals.actieveAiCallJob) return { maakConcept: false, reason: "ai_belafspraak_actief" };

  // Outbound ná de bezichtiging = al opgevolgd. Outbound vlak ervóór (meestal
  // afspraakbevestiging) telt bewust niet. Inbound vlak vóór of ná = lopend gesprek.
  const inboundCutoff = new Date(bezichtiging.getTime() - settings.contactVoorloopUren * 3_600_000);
  if (signals.laatsteWaOutboundAt && signals.laatsteWaOutboundAt > bezichtiging) {
    return { maakConcept: false, reason: "recent_whatsapp_contact" };
  }
  if (signals.laatsteWaInboundAt && signals.laatsteWaInboundAt > inboundCutoff) {
    return { maakConcept: false, reason: "recent_whatsapp_contact" };
  }
  if (signals.laatsteAnsweredCallAt && signals.laatsteAnsweredCallAt > bezichtiging) {
    return { maakConcept: false, reason: "recent_telefonisch_contact" };
  }
  if (signals.laatsteEmailSendAt && signals.laatsteEmailSendAt > bezichtiging) {
    return { maakConcept: false, reason: "recent_email_contact" };
  }
  if (signals.anderDraftVoorContactAt && signals.anderDraftVoorContactAt > bezichtiging) {
    return { maakConcept: false, reason: "recent_concept_zelfde_contact" };
  }

  if (!kandidaat.mauticContactId) {
    return {
      maakConcept: false,
      reason: kandidaat.heeftRealworksRelatie
        ? "realworks_relatie_zonder_mautic_koppeling"
        : "geen_realworks_relatie_of_mautic_koppeling",
    };
  }
  if (!kandidaat.contactTelefoon || !toWhatsAppJid(kandidaat.contactTelefoon)) {
    return { maakConcept: false, reason: "geen_telefoonnummer" };
  }

  return { maakConcept: true };
}

export function renderFollowUpTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  ));
}

const WEEKDAGEN = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];

const localDate = (date: Date) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);

export function weekdaysAfterViewing(viewing: Date, now: Date) {
  const start = Date.parse(localDate(viewing));
  const end = Date.parse(localDate(now));
  let count = 0;
  for (let day = start + 86_400_000; day <= end; day += 86_400_000) {
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

export function dagLabelVoor(bezichtigingDatum: Date, now: Date): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dagen = Math.round((startOfDay(now) - startOfDay(bezichtigingDatum)) / 86_400_000);
  if (dagen <= 1) return "gisteren";
  if (dagen === 2) return "eergisteren";
  if (dagen <= 6) return `afgelopen ${WEEKDAGEN[bezichtigingDatum.getDay()]}`;
  return `op ${new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long" }).format(bezichtigingDatum)}`;
}

export function metRcode(url: string, agrcode: string | null, enabled: boolean): string {
  const rcode = agrcode?.trim();
  if (!enabled || !rcode) return url;
  return `${url}${url.includes("?") ? "&" : "?"}rcode=${encodeURIComponent(rcode)}`;
}

export interface PrepareRunResult {
  modelAssessments:number;
  reused:number;
  ok: boolean;
  enabled: boolean;
  dryRun: boolean;
  windowFrom: string;
  windowTo: string;
  created: { draftId: string | null; afspraakId: string; recipientName: string | null }[];
  skipped: { afspraakId: string; systemid: number | null; reason: SkipReason }[];
  errors: { afspraakId: string; message: string }[];
}

function mostRecent(...dates: (Date | undefined | null)[]) {
  return dates.reduce<Date | null>((latest, date) => date && (!latest || date > latest) ? date : latest, null);
}

export async function verzamelSignals(afspraak: {
  id: string;
  mauticContactId: number | null;
  contactTelefoon: string | null;
}): Promise<ContactSignals> {
  const jid = afspraak.contactTelefoon ? toWhatsAppJid(afspraak.contactTelefoon) : null;
  const phoneFormats = afspraak.contactTelefoon
    ? Object.values(normalizePhoneNumber(afspraak.contactTelefoon)).filter(Boolean)
    : [];

  const conversation = { OR: [
    ...(afspraak.mauticContactId ? [{ mauticContactId: afspraak.mauticContactId }] : []),
    ...(jid ? [{ waPhone: jid, mauticContactId: null }] : []),
  ] };
  const [bestaandDraft, laatsteInbound, laatsteOutbound, laatsteCall, laatsteEmailSend, anderDraft, actieveJob, personalThread] =
    await Promise.all([
      prisma.followUpDraft.findFirst({
        where: { agendaAfspraakId: afspraak.id, purpose: { in: [BEZICHTIGING_FOLLOWUP_PURPOSE, "bezichtiging_followup_persoonlijk"] } },
        select: { id: true },
      }),
      conversation.OR.length
        ? prisma.waMessage.findFirst({
            where: { direction: "INBOUND", conversation },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true, body: true },
          })
        : null,
      conversation.OR.length
        ? prisma.waMessage.findFirst({
            where: { direction: "OUTBOUND", conversation },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true, body: true },
          })
        : null,
      afspraak.mauticContactId || phoneFormats.length
        ? prisma.call.findFirst({
            where: {
              reason: { in: ["completed", "answered"] },
              OR: [
                ...(afspraak.mauticContactId ? [{ mauticContactId: afspraak.mauticContactId }] : []),
                ...(phoneFormats.length
                  ? [{ callerNumber: { in: phoneFormats } }, { destinationNumber: { in: phoneFormats } }]
                  : []),
              ],
            },
            orderBy: { timestamp: "desc" },
            select: { timestamp: true },
          })
        : null,
      afspraak.mauticContactId
        ? prisma.mauticEvent.findFirst({
            where: { mauticContactId: afspraak.mauticContactId, eventType: "email.send" },
            orderBy: { occurredAt: "desc" },
            select: { occurredAt: true },
          })
        : null,
      afspraak.mauticContactId || phoneFormats.length
        ? prisma.followUpDraft.findFirst({
            where: {
              status: { not: "rejected" },
              AND: [{ OR: [{ agendaAfspraakId: null }, { agendaAfspraakId: { not: afspraak.id } }] }],
              OR: [
                ...(afspraak.mauticContactId ? [{ mauticContactId: afspraak.mauticContactId }] : []),
                ...(phoneFormats.length ? [{ recipientPhone: { in: phoneFormats } }] : []),
              ],
            },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          })
        : null,
      prisma.aiCallJob.findFirst({
        where: { agendaAfspraakId: afspraak.id, status: { notIn: ["cancelled", "failed"] } },
        select: { id: true },
      }),
      jid && afspraak.mauticContactId ? prisma.waReplyThread.findFirst({
        where: { account: "personal", chatId: jid.replace("@s.whatsapp.net", "@c.us") },
        select: { lastReplyAt: true, events: { orderBy: { receivedAt: "desc" }, take: 1, select: { receivedAt: true } } },
      }) : null,
    ]);

  return {
    bestaandDraftVoorAfspraak: Boolean(bestaandDraft),
    laatsteWaTekst: !laatsteOutbound || (laatsteInbound && laatsteInbound.createdAt >= laatsteOutbound.createdAt)
      ? laatsteInbound?.body : laatsteOutbound.body,
    laatsteWaInboundAt: mostRecent(laatsteInbound?.createdAt, personalThread?.events[0]?.receivedAt),
    laatsteWaOutboundAt: mostRecent(laatsteOutbound?.createdAt, personalThread?.lastReplyAt),
    laatsteAnsweredCallAt: laatsteCall?.timestamp ?? null,
    laatsteEmailSendAt: laatsteEmailSend?.occurredAt ?? null,
    anderDraftVoorContactAt: anderDraft?.createdAt ?? null,
    actieveAiCallJob: Boolean(actieveJob),
  };
}

export async function prepareBezichtigingFollowUpDrafts(options?: {
  dryRun?: boolean;
  now?: Date;
}): Promise<PrepareRunResult> {
  const now = options?.now ?? new Date();
  const dryRun = options?.dryRun === true;
  const settings = await getBezichtigingFollowUpSettings();
  const venster = berekenVenster(now, settings);
  const result: PrepareRunResult = {
    modelAssessments:0,reused:0,
    ok: true,
    enabled: settings.enabled,
    dryRun,
    windowFrom: venster.from.toISOString(),
    windowTo: venster.to.toISOString(),
    created: [],
    skipped: [],
    errors: [],
  };

  if (!settings.enabled) {
    await schrijfLastRun(result, dryRun);
    return result;
  }

  if(!dryRun)await prisma.serviceDecision.deleteMany({where:{expires:{lt:now}}});
  const afspraken = await prisma.agendaAfspraak.findMany({
    where: {
      agbegin: { gte: venster.from, lte: venster.to },
      OR: [{ aginactive: false }, { aginactive: null }],
    },
    include: {
      project: { select: { id: true, name: true, realworksId: true, woningAdres: true } },
      lead: { select: { naam: true, telefoon: true } },
    },
    orderBy: { agbegin: "asc" },
  });

  const bezichtigingen = afspraken.filter((afspraak) => isIndividueleBezichtiging(afspraak.agtype));

  let enriched = 0;
  for (let index = 0; index < bezichtigingen.length; index += 1) {
    let afspraak = bezichtigingen[index];
    if((await heldAppointments(prisma,[{agendaAfspraakId:afspraak.id,mauticContactId:afspraak.mauticContactId}])).size){
      result.skipped.push({afspraakId:afspraak.id,systemid:afspraak.systemid,reason:"afspraak_met_eigen_vervolg"});
      continue;
    }
    if (!afspraak.mauticContactId && afspraak.enrichmentStatus === "needs_review") {
      result.skipped.push({afspraakId:afspraak.id, systemid:afspraak.systemid, reason:"contactidentiteit_beoordelen"});
      continue;
    }

    // Verrijk alleen wat nog geen contactkoppeling heeft (gecapt: Mautic/Realworks-calls).
    if ((!afspraak.mauticContactId || !afspraak.contactTelefoon) && enriched < settings.maxEnrichPerRun) {
      enriched += 1;
      try {
        const owner = await verifyViewingRelation(afspraak.agrcode, afspraak.relationRelationid, afspraak.mauticContactId);
        const known = owner ? await getContact(owner) : null;
        if (owner && !known) throw Error("Contact kon niet worden gelezen");
        const updated = known ? {
          mauticContactId: known.id, contactNaam: [known.firstname, known.lastname].filter(Boolean).join(" ") || afspraak.contactNaam,
          contactTelefoon: known.mobile || known.phone || afspraak.contactTelefoon,
          contactEmail: known.email || afspraak.contactEmail,
          projectId: afspraak.projectId || (afspraak.agobjcode ? (await prisma.project.findFirst({
            where: { realworksId: afspraak.agobjcode }, select: { id: true },
          }))?.id : null) || null,
        } : dryRun ? null : await enrichAgendaAfspraak(afspraak.id);
        if (updated) {
          const project = afspraak.project
            ?? (updated.projectId
              ? await prisma.project.findUnique({
                  where: { id: updated.projectId },
                  select: { id: true, name: true, realworksId: true, woningAdres: true },
                })
              : null);
          afspraak = { ...afspraak, ...updated, project, lead: afspraak.lead ?? null };
        }
      } catch (err) {
        result.errors.push({
          afspraakId: afspraak.id,
          message: `Verrijken mislukt: ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }
    }

    const telefoon = afspraak.contactTelefoon || afspraak.lead?.telefoon || null;
    const kandidaat: FollowUpKandidaat = {
      afspraakId: afspraak.id,
      agtype: afspraak.agtype,
      agstatus: afspraak.agstatus,
      heeftRealworksRelatie: Boolean(afspraak.agrcode?.trim() || afspraak.relationRelationid?.trim()),
      agbegin: afspraak.agbegin,
      aginactive: afspraak.aginactive,
      mauticContactId: afspraak.mauticContactId,
      contactTelefoon: telefoon,
    };

    let beslissing: FollowUpBeslissing;
    let report = "";
    try {
      const signals = await verzamelSignals({
        id: afspraak.id,
        mauticContactId: afspraak.mauticContactId,
        contactTelefoon: telefoon,
      });
      beslissing = beslisFollowUp(kandidaat, signals, now, settings);
      if (beslissing.maakConcept && afspraak.mauticContactId && afspraak.agbegin) {
        const [appointment, notes] = await Promise.all([
          readNextAppointment(afspraak, afspraak.agbegin), readViewingNotes(afspraak.mauticContactId, afspraak.id, afspraak.agbegin),
        ]);
        const mail = notes.latest;
        report = notes.report;
        const lastWa = mostRecent(signals.laatsteWaInboundAt, signals.laatsteWaOutboundAt);
        // A recent exchange may already settle the question in the standard template.
        const recentSince = new Date(afspraak.agbegin.getTime() - 14 * 86_400_000);
        const address = (afspraak.project?.woningAdres || afspraak.agdescr?.split(",")[0])?.trim();
        const originalConfirmation = mail && isOriginalViewingConfirmation(mail.text, address);
        const nextConfirmation = mail && isOriginalViewingConfirmation(mail.text, appointment?.address);
        const afspraakGenoemd = /\b(afgesproken|afgezegd|annuleren|verplaat(?:st|sen)|geen interesse|huis gekocht|gestopt met zoeken)\b/i;
        const openAfspraak = afspraakGenoemd.test(signals.laatsteWaTekst || "") ||
          (mail && !originalConfirmation && !nextConfirmation && afspraakGenoemd.test(mail.text));
        if (appointment) {
          beslissing = { maakConcept: false, reason: "vervolgafspraak" };
        } else if (mail && !nextConfirmation && mail.at > afspraak.agbegin) {
          beslissing = { maakConcept: false, reason: "recent_email_contact" };
        } else if (openAfspraak || (lastWa && lastWa >= recentSince) || (mail && mail.at >= recentSince && !originalConfirmation && !nextConfirmation)) {
          beslissing = { maakConcept: false, reason: "contacthistorie_beoordelen" };
        }
      }
    } catch (err) {
      result.errors.push({
        afspraakId: afspraak.id,
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    if (!beslissing.maakConcept) {
      result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid ?? null, reason: beslissing.reason });
      continue;
    }

    if (result.created.length >= settings.maxDraftsPerRun) {
      result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid ?? null, reason: "max_per_run_bereikt" });
      continue;
    }

    try {
      const when = afspraak.agbegin!;
      const werkdagen = weekdaysAfterViewing(when, now);
      if (werkdagen < 3 && !report) {
        result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid, reason: "bedenktijd" });
        continue;
      }
      const code = afspraak.project?.realworksId || afspraak.agobjcode;
      const basis=await listingBasis(code,when,afspraak.project?.woningAdres||null,now);
      const address=basis.address,price=werkdagen>=3?basis.price:undefined;
      const resources = await replyResources({ mauticContactId: afspraak.mauticContactId, conversationId: null }, [report], address);
      const hasSearch = !!(resources.preferences?.length || resources.locations?.length || resources.budgets?.length);
      if (!report && !price && !hasSearch) {
        result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid, reason: "geen_concrete_aanleiding" });
        continue;
      }
      const plan=await planViewing(afspraak.mauticContactId!,telefoon!,report,now);
      if(!plan){
        result.skipped.push({afspraakId:afspraak.id,systemid:afspraak.systemid,reason:"andere_opvolging_actief"});
        continue;
      }
      const generator = selectWhatsAppReplyGenerator("office");
      if (!generator) throw Error("Conceptgenerator niet ingesteld");
      const contactNaam = afspraak.contactNaam || afspraak.lead?.naam || "";
      const naam = contactNaam.includes("@") ? "" : contactNaam;
      const viewing = { klantcontext:plan.facts, woning: address, bezichtigdOp: localDate(when), vandaag: localDate(now),
          verslag: report, naam, prijswijziging: price || undefined, binnenBedenktijd: werkdagen < 3 };
      let market:object={};
      const suggestion=await evaluateOnce({appointment:afspraak.id,now,report,dryRun,resources,
        capture:(query,marketHash)=>{market={query,marketHash};},
        evidence:[basis.hash,report,telefoon,plan.advice,afspraak.mauticContactId,when,address,naam,price,viewing.binnenBedenktijd,viewing.klantcontext],
        generate:context=>{result.modelAssessments++;return generateWhatsAppReplySuggestion(generator,{inbound:[],resources:context,viewing});}});
      if(!suggestion)result.reused++;
      if(!suggestion?.body){
        result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid, reason: "geen_concrete_aanleiding" });
        continue;
      }
      const own=resources.homes.some(h=>suggestion.body.includes(h.url)||suggestion.body.toLowerCase().includes(h.title.toLowerCase()))?digest(resources.homes):undefined;
      const supply=JSON.stringify({hash:basis.hash,own,...market});
      let body = suggestion.body;
      const links = [...new Set(linksIn(body))].map(url => {
        const item = [...resources.homes, ...resources.pages].find(resource => resource.url === url);
        const woning = resources.homes.some(home => home.url === url);
        const tracked = woning && officePage(url) ? metRcode(url, afspraak.agrcode, settings.rcodeTracking) : url;
        if (url !== tracked) body = body.replaceAll(url, tracked);
        return { title: item?.title || url, url: tracked, type: woning ? "woning" : "link" };
      });

      if (dryRun) {
        result.created.push({ draftId: null, afspraakId: afspraak.id, recipientName: naam || null });
        continue;
      }

      const currentSignals = await verzamelSignals({ id: afspraak.id, mauticContactId: kandidaat.mauticContactId, contactTelefoon: telefoon });
      const latestDecision = beslisFollowUp(kandidaat, currentSignals, now, settings);
      if (!latestDecision.maakConcept) {
        result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid, reason: latestDecision.reason });
        continue;
      }
      const draft = await prisma.$transaction(async tx=>{const created=await tx.followUpDraft.create({
        data: {
          channel: "whatsapp",
          purpose: BEZICHTIGING_FOLLOWUP_PURPOSE,
          agendaAfspraakId: afspraak.id,
          mauticContactId: afspraak.mauticContactId,
          projectId: afspraak.projectId,
          recipientName: naam || null,
          recipientPhone: telefoon,
          recipientEmail: afspraak.contactEmail,
          body,
          links,
          status: "draft",
          createdBy: BEZICHTIGING_FOLLOWUP_CREATED_BY,
        },
      });
      await bindViewing(tx,created,{...plan,supply},["Eigen bezichtiging",address||afspraak.project?.name,localDate(when)].filter(Boolean).join(" · ")+". "+(report?"Verslag beschikbaar. ": "")+(price?"Gewijzigde vraagprijs gecontroleerd. ":"")+(hasSearch?"Zoekprofiel aanwezig. ":"")+"Controleer de actuele aanleiding.");
      await logChange(tx,"concept",created.id,"system","voorbereid",null,created,afspraak.id);
      return created;});
      result.created.push({ draftId: draft.id, afspraakId: afspraak.id, recipientName: naam || null });
    } catch (err) {
      if(err instanceof Hold||err instanceof Stale){
        result.skipped.push({afspraakId:afspraak.id,systemid:afspraak.systemid,reason:err instanceof Hold?"contacthistorie_beoordelen":"andere_opvolging_actief"});
      } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        // Race met een parallelle run; de unique op (agendaAfspraakId, purpose) hield het tegen.
        result.skipped.push({ afspraakId: afspraak.id, systemid: afspraak.systemid ?? null, reason: "al_concept_voor_afspraak" });
      } else {
        result.errors.push({
          afspraakId: afspraak.id,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  await schrijfLastRun(result, dryRun);
  return result;
}

async function schrijfLastRun(result: PrepareRunResult, dryRun: boolean) {
  if (dryRun) return;
  const value = {
    at: new Date().toISOString(),
    enabled: result.enabled,
    windowFrom: result.windowFrom,
    windowTo: result.windowTo,
    created: result.created.length,
    modelAssessments:result.modelAssessments,reused:result.reused,
    skippedCount:result.skipped.length,errorCount:result.errors.length,
    reasons:result.skipped.reduce<Record<string,number>>((acc,s)=>{acc[s.reason]=(acc[s.reason]||0)+1;return acc;},{}),
    skipped: result.skipped.slice(0, 50),
    errors: result.errors.slice(0, 20),
  };
  await prisma.appSetting.upsert({
    where: { key: LAST_RUN_KEY },
    update: { value },
    create: { key: LAST_RUN_KEY, value },
  }).catch((err) => {
    console.error("Laatste-run rapportage opslaan mislukt:", err);
  });
}

export async function getBezichtigingFollowUpLastRun() {
  const setting = await prisma.appSetting.findUnique({ where: { key: LAST_RUN_KEY } }).catch(() => null);
  return setting?.value ?? null;
}
