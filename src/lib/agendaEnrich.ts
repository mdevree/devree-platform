import { contactWrite } from "./contactWrite";
import { isRecoveryKind } from "./agendaRecovery";
import { oneProject, usableProject } from "./agendaProject";
import type { AgendaAfspraak } from "@prisma/client";
import { eligibleViewing, reconcileViewingContact } from "./viewingContactImport";
import { prisma } from "@/lib/prisma";
import {
  createContact,
  getContact,
  searchContactByEmail,
  updateContact,
  verifyViewingRelation,
  getContactFull,
  type MauticContact,
  type MauticContactFull,
} from "@/lib/mautic";
import { koppelAfspraakAanLead } from "@/lib/kijkerKoppeling";
import { findRealworksContactForAgenda, type RealworksRelationContact } from "@/lib/agendaRealworksContact";

const AMSTERDAM_TIME_ZONE = "Europe/Amsterdam";

export function isBezichtigingType(type: string | null): boolean {
  return /bezicht|viewing/i.test(type ?? "");
}

function formatMauticDateTime(date: Date | null): string | null {
  if (!date) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: AMSTERDAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day} ${byType.hour}:${byType.minute}:${byType.second}`;
}

function buildWoningAdres(project: {
  woningAdres: string | null;
  woningPostcode?: string | null;
  woningPlaats: string | null;
} | null): string | null {
  if (!project?.woningAdres) return null;
  const plaatsregel = [project.woningPostcode, project.woningPlaats].filter(Boolean).join(" ");
  return [project.woningAdres, plaatsregel].filter(Boolean).join(", ");
}

function buildAfspraakAdres(
  project: {
    woningAdres: string | null;
    woningPostcode?: string | null;
    woningPlaats: string | null;
  } | null,
  afspraak: {
    agdescr: string | null;
    aglocation: string | null;
  }
): string | null {
  return buildWoningAdres(project) ?? afspraak.agdescr ?? afspraak.aglocation ?? null;
}

function contactNaam(contact: Pick<MauticContact, "firstname" | "lastname">): string {
  return `${contact.firstname} ${contact.lastname}`.trim();
}

function normalizeEmail(email: string | null | undefined): string | null {
  return email?.trim().toLowerCase() || null;
}

function hasIdentity(contact: MauticContact | null): boolean {
  if (!contact) return false;
  return Boolean(contact.firstname || contact.lastname || contact.company || contact.email || contact.mobile || contact.phone);
}

function matchesRealworksContact(
  contact: MauticContact | null,
  realworksContact: RealworksRelationContact | null
): boolean {
  if (!contact || !realworksContact) return false;
  const rwEmail = normalizeEmail(realworksContact.email);
  if (rwEmail && normalizeEmail(contact.email) === rwEmail) return true;
  const rwPhone = realworksContact.mobile || realworksContact.phone;
  if (rwPhone && [contact.mobile, contact.phone].filter(Boolean).includes(rwPhone)) return true;
  return Boolean(realworksContact.name && contactNaam(contact).toLowerCase() === realworksContact.name.toLowerCase());
}

function realworksContactFields(
  contact: RealworksRelationContact,
  agrcode: string | null
): Record<string, string | number | null> {
  const fields: Record<string, string | number | null> = {
    realworks_code: contact.realworksCode || agrcode,
  };
  if (contact.firstname) fields.firstname = contact.firstname;
  if (contact.lastname) fields.lastname = contact.lastname;
  if (contact.email) fields.email = contact.email;
  if (contact.mobile) fields.mobile = contact.mobile;
  if (contact.phone) fields.phone = contact.phone;
  return fields;
}

async function resolveMauticContactForAfspraak(
  agrcode: string | null,
  byRealworksCode: MauticContactFull | null,
  realworksContact: RealworksRelationContact | null,
  relationId: string | null,
): Promise<MauticContact | null> {
  if (byRealworksCode && !hasIdentity(byRealworksCode) &&
      !(relationId && byRealworksCode.realworksSystemId === relationId)) {
    throw Error("De relatiecode staat alleen op een anonieme bezoekerskaart");
  }
  if (!realworksContact) return byRealworksCode;

  const byEmail = realworksContact.email
    ? await searchContactByEmail(realworksContact.email)
    : null;

  if (byRealworksCode && byEmail && byRealworksCode.id !== byEmail.id) {
    throw Error("Relatiecode en e-mailadres wijzen naar verschillende Mautic-kaarten");
  }
  let chosen = byRealworksCode ?? byEmail;
  if (chosen) {
    const full = byRealworksCode ?? await getContactFull(chosen.id);
    if (!full) throw Error("De gevonden Mautic-kaart kon niet worden teruggelezen");
    const code = realworksContact.realworksCode || agrcode;
    const sourceId = realworksContact.relationId;
    if ((code && full.realworksCode && full.realworksCode !== code) ||
        (sourceId && full.realworksSystemId && full.realworksSystemId !== sourceId && full.realworksSystemId !== code)) {
      throw Error("De Mautic-kaart hoort bij een andere Realworks-relatie");
    }
    const sameName = Boolean(realworksContact.name && contactNaam(chosen).toLowerCase() === realworksContact.name.toLowerCase());
    const knownNumbers = [chosen.mobile, chosen.phone];
    const samePhone = [realworksContact.mobile, realworksContact.phone].some(phone => phone && knownNumbers.includes(phone));
    if (sourceId !== full.realworksSystemId || !sourceId) {
      if (!(byRealworksCode && matchesRealworksContact(chosen, realworksContact)) && !sameName && !samePhone) {
        throw Error("De identiteit van de agendarelatie is onvoldoende bevestigd");
      }
    }
  } else if (realworksContact.email || realworksContact.mobile || realworksContact.name) {
    chosen = await createContact({
      firstname: realworksContact.firstname,
      lastname: realworksContact.lastname,
      email: realworksContact.email || undefined,
      mobile: realworksContact.mobile || undefined,
      phone: realworksContact.phone || undefined,
    });
  }

  if (chosen) {
    const updated = await updateContact(chosen.id, realworksContactFields(realworksContact, agrcode));
    if (!updated) throw Error("Mautic heeft het opslaan van de agendarelatie niet bevestigd");
    return updated;
  }

  return null;
}

async function contactForAppointment(afspraak: AgendaAfspraak) {
  if (eligibleViewing(afspraak)) {
    const result = await reconcileViewingContact(afspraak.systemid);
    if (result.status !== "linked") return null;
    const contact = await getContact(result.contactId);
    if (!contact) throw Error("Gekoppeld Mautic-contact is niet beschikbaar");
    return contact;
  }
  return contactWrite(async tx=>{
  if(await tx.appSetting.findUnique({where:{key:"agenda.ical.proof."+afspraak.systemid}})) throw Error("Controleer het afspraakbewijs");
  const [ownerId, captured] = await Promise.all([
    verifyViewingRelation(afspraak.agrcode, afspraak.relationRelationid, null, true),
    findRealworksContactForAgenda(afspraak,false,tx),
  ]);
  if (captured?.realworksCode && afspraak.agrcode && captured.realworksCode !== afspraak.agrcode) {
    throw Error("De vastgelegde relatiekaart heeft een andere Realworks-code dan de afspraak");
  }
  const existing = ownerId ? await getContactFull(ownerId) : null;
  if (ownerId && !existing) throw Error("De eigenaar van de Realworks-relatie ontbreekt in Mautic");
  // Only the isolated day reader may create contacts for the recovery worklist.
  if (afspraak.employeeEmployeeid===756270 && isRecoveryKind(afspraak.agtype) &&
      afspraak.agrcode && afspraak.relationRelationid) {
    if (!existing || existing.realworksSystemId!==afspraak.relationRelationid || existing.realworksCode!==afspraak.agrcode ||
        (afspraak.mauticContactId && afspraak.mauticContactId!==existing.id)) return null;
    return existing;
  }
  return resolveMauticContactForAfspraak(afspraak.agrcode, existing, captured, afspraak.relationRelationid);
  });
}

export type EnrichedAgendaAfspraak = NonNullable<Awaited<ReturnType<typeof enrichAgendaAfspraak>>>;

/**
 * Verrijk een agenda-afspraak: Mautic-contact opzoeken/aanmaken via Realworks-gegevens,
 * project koppelen, Lead (kijker) koppelen en Mautic-afspraakvelden bijwerken.
 * Geeft null terug als de afspraak niet bestaat.
 */
export async function enrichAgendaAfspraak(afspraakId: string) {
  const afspraak = await prisma.agendaAfspraak.findUnique({ where: { id: afspraakId } });
  if (!afspraak) return null;

  if(await prisma.appSetting.findUnique({where:{key:"agenda.ical.proof."+afspraak.systemid}})){
    // A verified meeting is not a mandate to change a primary CRM identity, create a lead or populate campaign fields.
    const proof=await prisma.$queryRaw<{contact_id:number}[]>`SELECT contact_id FROM dv_agenda_checked WHERE appointment_id=${afspraak.id}`;
    if(proof.length!==1 || proof[0].contact_id!==afspraak.mauticContactId) return null;
    return prisma.agendaAfspraak.findUnique({where:{id:afspraak.id,updatedAt:afspraak.updatedAt},
      include:{project:{select:{id:true,name:true,woningAdres:true,woningPostcode:true,woningPlaats:true}}}});
  }
  const direct = afspraak.agobjcode ? await oneProject(afspraak.agobjcode) : null;
  if (direct && afspraak.projectId && direct.id !== afspraak.projectId) throw Error("Controleer de afwijkende projectkoppeling.");
  const project=direct ?? (afspraak.projectId ? await prisma.project.findUnique({where:{id:afspraak.projectId}}) : null);
  if (project && (!usableProject(project) || (afspraak.agobjcode && project.realworksId && afspraak.agobjcode!==project.realworksId)))
    throw Error("Controleer de status en objectcode van het project.");
  if(afspraak.enrichmentStatus==="needs_review" && (!afspraak.agrcode || !afspraak.relationRelationid)) return null;
  const mauticContact=await contactForAppointment(afspraak);
  const current = await prisma.agendaAfspraak.findUnique({where:{id:afspraak.id}});
  if (!current || current.agrcode !== afspraak.agrcode || current.relationRelationid !== afspraak.relationRelationid) return null;
  if (!mauticContact && afspraak.employeeEmployeeid===756270 && isRecoveryKind(afspraak.agtype) &&
      afspraak.agrcode && afspraak.relationRelationid) {
    return prisma.agendaAfspraak.findUnique({where:{id:afspraak.id,updatedAt:current.updatedAt},
      include:{project:{select:{id:true,name:true,woningAdres:true,woningPostcode:true,woningPlaats:true}}}});
  }
  const hasContact = mauticContact !== null;
  const hasProject = project !== null;

  let enrichmentStatus: string;
  if (hasContact && hasProject) enrichmentStatus = "ok";
  else if (!hasContact && current.enrichmentStatus === "needs_review") enrichmentStatus = "needs_review";
  else if (!hasContact && !hasProject) enrichmentStatus = "no_contact";
  else if (!hasContact) enrichmentStatus = "no_contact";
  else enrichmentStatus = "no_project";

  const updated = await prisma.agendaAfspraak.update({
    where: { id: afspraakId, projectId: afspraak.projectId, agobjcode: afspraak.agobjcode, agrcode: current.agrcode, relationRelationid: current.relationRelationid, mauticContactId:current.mauticContactId },
    data: {
      contactNaam: mauticContact
        ? `${mauticContact.firstname} ${mauticContact.lastname}`.trim()
        : afspraak.contactNaam,
      contactEmail: mauticContact?.email ?? afspraak.contactEmail,
      contactTelefoon: mauticContact?.mobile ?? mauticContact?.phone ?? afspraak.contactTelefoon,
      mauticContactId: mauticContact?.id ?? current.mauticContactId,
      projectId: project?.id ?? afspraak.projectId,
      enrichedAt: new Date(),
      enrichmentStatus,
    },
    include: {
      project: {
        select: { id: true, name: true, woningAdres: true, woningPostcode: true, woningPlaats: true },
      },
    },
  });

  // Brug naar het kijker-systeem: koppel/maak een Lead (kijker) en hang die aan
  // de woning. Best-effort — een fout hier mag de enrich-respons niet breken.
  if (updated.mauticContactId) {
    try {
      await koppelAfspraakAanLead(updated);
    } catch (err) {
      console.error("Kijker-koppeling mislukt bij enrich:", err);
    }
  }

  // Vul Mautic afspraakvelden zodat templates zoals
  // {contactfield=bezichtiging_adres} en {contactfield=volgende_afspraak_datum}
  // direct bruikbaar zijn na agenda-enrichment.
  if (updated.mauticContactId) {
    try {
      const afspraakAdres = buildAfspraakAdres(updated.project, updated);
      const isBezichtiging = isBezichtigingType(updated.agtype);
      const fields: Record<string, string | number | null> = {
        afspraak_type: updated.agtype ?? null,
        volgende_afspraak_datum: formatMauticDateTime(updated.agbegin),
        volgende_afspraak_status: updated.aginactive ? "geannuleerd" : "gepland",
      };

      if (afspraakAdres) {
        fields.woning_adres = afspraakAdres;
      }

      if (isBezichtiging) {
        fields.bezichtiging_adres = afspraakAdres;
        fields.bezichtiging_datum = formatMauticDateTime(updated.agbegin);
      }

      await updateContact(updated.mauticContactId, fields);
    } catch (err) {
      console.error("Mautic afspraakvelden bijwerken mislukt bij enrich:", err);
    }
  }

  return updated;
}
