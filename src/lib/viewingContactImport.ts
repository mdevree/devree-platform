import type { AgendaAfspraak } from "@prisma/client";
import { prisma } from "./prisma";
import { mauticFetch } from "./mautic";
import { isIndividueleBezichtiging } from "./systemDataQuality";
import { readAgendaContactPreview } from "./agendaContactPreview";
import "../../n8n/lib/realworks-contact-matching.js";
import type * as ContactMatching from "../../n8n/lib/realworks-contact-matching";
import { findRealworksContactForAgenda } from "./agendaRealworksContact";

const { lookupRequests, resolveContact, checkWrite, verifyContact } = (
  globalThis as typeof globalThis & { RealworksContactMatching: typeof ContactMatching }
).RealworksContactMatching;

type Appointment = Pick<
  AgendaAfspraak,
  | "systemid"
  | "agtype"
  | "agdescr"
  | "agstatus"
  | "aginactive"
  | "agrcode"
  | "relationRelationid"
  | "mauticContactId"
>;
export type ViewingEvidence = { code: string; relationId: string; html: string; kind?: "P" | "B" };
type MauticRecord = { id: number; fields?: { all?: Record<string, string> } };
type ContactBody = { contact?: MauticRecord; contacts?: Record<string, MauticRecord> };

function corroboratesEmail(
  person: NonNullable<ReturnType<typeof readAgendaContactPreview>>,
  fields: Record<string, string>,
) {
  const name = (s: string | undefined) => s?.trim().toLocaleLowerCase("nl").normalize("NFKC");
  const phone = (s: string | undefined) => s?.replace(/[^0-9]/g, "").replace(/^(?:0031|31|0)/, "");
  if (person.company) return Boolean(fields.company && name(fields.company) === name(person.company));
  const sameName = Boolean(person.firstname && person.lastname) &&
    name(person.lastname) === name(fields.lastname) && name(person.firstname) === name(fields.firstname);
  return (
    sameName ||
    [person.phone, person.mobile].some((value) => {
      const number = phone(value);
      return (
        number &&
        number.length >= 8 &&
        [fields.phone, fields.mobile].some((existing) => phone(existing) === number)
      );
    })
  );
}

export function eligibleViewing(a: Appointment) {
  return (
    isIndividueleBezichtiging(a.agtype) &&
    !a.aginactive &&
    !/geannuleerd|vervallen|cancel|reservering/i.test(a.agstatus ?? "") &&
    /^[1-9]\d*$/.test(a.agrcode ?? "") &&
    /^[1-9]\d*$/.test(a.relationRelationid ?? "")
  );
}

async function request(url: string, options: RequestInit = {}) {
  const { pathname, search } = new URL(url);
  const path = pathname + search;
  const response = await mauticFetch(path, { ...options, signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw Error(`Mautic gaf HTTP ${response.status}`);
  return { statusCode: response.status, body: (await response.json()) as ContactBody };
}

export async function reconcileViewingContact(systemid: number, evidence?: ViewingEvidence, dryRun = false) {
  return prisma.$transaction(
    async (db) => {
      // Serialize competing agenda imports across workers. Rollback releases the lock even on timeout.
      // InnoDB holds the unique key until commit. Re-check the appointment after acquiring it.
      if (!dryRun)
        await db.appSetting.upsert({
          where: { key: "agenda_contact_import_lock" },
          create: { key: "agenda_contact_import_lock", value: true },
          update: { value: true },
        });
      if (!dryRun)
        await db.$queryRaw`SELECT id FROM agenda_afspraken WHERE systemid = ${systemid} FOR UPDATE`;
      const a = await db.agendaAfspraak.findUnique({ where: { systemid } });
      if (!a) return { status: "not_imported" } as const;
      if (!eligibleViewing(a)) return { status: "ineligible" } as const;
      if (evidence && (evidence.code !== a.agrcode || evidence.relationId !== a.relationRelationid)) {
        return { status: "changed" } as const;
      }
      if (a.mauticContactId) return { status: "linked", contactId: a.mauticContactId } as const;
      let person =
        evidence && readAgendaContactPreview(evidence.html, a.agtype!, a.agdescr ?? "", a.agstatus ?? "", evidence.kind);
      if (!person && !evidence && a.enrichmentStatus !== "needs_review") {
        const card = await findRealworksContactForAgenda(a, true, db);
        if (
          card?.source === "person_save" &&
          card.relationId === a.relationRelationid &&
          card.realworksCode === a.agrcode &&
          card.firstname &&
          card.lastname &&
          card.email &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(card.email)
        ) {
          person = {
            firstname: card.firstname,
            lastname: card.lastname,
            email: card.email.trim().toLowerCase(),
            phone: card.phone || "",
            mobile: card.mobile || "",
          };
        }
      }
      const identifiers = { realworks_code: a.agrcode!, systemid: a.relationRelationid! };
      const mapped: Record<string, string> = { ...identifiers };
      if (person) Object.assign(mapped, person);
      const queries = lookupRequests(mapped);
      const replies = await Promise.all(queries.map((q) => request(q.url)));
      let plan = resolveContact(mapped, replies, Object.keys(mapped));
      if (plan.status === "ready" && plan.matchStrategy === "realworks_code") {
        const response = replies[queries.findIndex((query) => query.kind === "realworks_code")];
        const fields = Object.values(response.body.contacts ?? {})[0]?.fields?.all;
        if (fields && !fields.systemid &&
            ![fields.firstname, fields.lastname, fields.company, fields.email, fields.mobile, fields.phone].some(value => value?.trim())) {
          plan = {
            status: "error", code: "anonymous_tracking_contact",
            reason: "De relatiecode staat alleen op een anonieme bezoekerskaart.", statusCode: 409,
          };
        }
      }
      if (plan.status === "ready" && plan.matchStrategy === "email" && person) {
        const emailReply = replies[queries.findIndex((query) => query.kind === "email")];
        const fields = Object.values(emailReply.body.contacts ?? {})[0]?.fields?.all;
        if (!fields || !corroboratesEmail(person, fields)) {
          plan = {
            status: "error",
            code: "email_identity_unverified",
            reason: "Naam of telefoon ontbreekt als bevestiging.",
            statusCode: 409,
          };
        }
      }
      if (plan.status === "error") {
        if (plan.statusCode >= 500) throw Error(plan.code);
        if (!dryRun) {
          await db.agendaAfspraak.updateMany({
            where: {
              systemid,
              agrcode: a.agrcode,
              relationRelationid: a.relationRelationid,
              mauticContactId: null,
            },
            data: { enrichmentStatus: "needs_review" },
          });
        }
        return { status: "review", reason: plan.code } as const;
      }
      if (a.enrichmentStatus === "needs_review" && !person)
        return { status: "review", reason: "previous_identity_conflict" } as const;
      if (!plan.mauticContactId && !person) return { status: "awaiting_details" } as const;
      if (dryRun)
        return {
          status: plan.mauticContactId ? "would_link" : "would_create",
          contactId: plan.mauticContactId,
        } as const;
      let contactId = plan.mauticContactId;
      let saved;
      if (person) {
        // Never overwrite an existing name, telephone or email from a calendar preview.
        if (contactId) plan.fields = identifiers;
        const write = checkWrite(
          await request(plan.url, { method: plan.method, body: JSON.stringify(plan.fields) }),
          plan,
        );
        if (write.status === "error") throw Error(write.code);
        saved = await request(write.url);
        const verified = verifyContact(saved, write);
        if (verified.status === "error") throw Error(verified.code);
        contactId = verified.mauticContactId;
      } else {
        saved = await request(`https://connect.devreemakelaardij.nl/api/contacts/${contactId}`);
      }
      const contact = saved.body.contact;
      const f = contact?.fields?.all;
      if (
        !contactId ||
        Number(contact?.id) !== contactId ||
        !f ||
        (f.realworks_code && String(f.realworks_code) !== identifiers.realworks_code) ||
        (f.systemid && String(f.systemid) !== identifiers.systemid) ||
        !(
          String(f.realworks_code) === identifiers.realworks_code ||
          String(f.systemid) === identifiers.systemid
        )
      ) {
        throw Error("Mautic-identiteit kon niet worden teruggelezen");
      }
      const others = await db.agendaAfspraak.findMany({
        where: {
          agrcode: a.agrcode,
          relationRelationid: a.relationRelationid,
          mauticContactId: null,
          OR: [{ systemid }, { enrichmentStatus: null }, { enrichmentStatus: { not: "needs_review" } }],
        },
        select: { systemid: true, agtype: true, agstatus: true, aginactive: true },
      });
      const ids = others
        .filter((other) => eligibleViewing({ ...a, ...other }))
        .map((other) => other.systemid);
      const count = await db.agendaAfspraak.updateMany({
        where: {
          systemid: { in: ids },
          agrcode: a.agrcode,
          relationRelationid: a.relationRelationid,
          mauticContactId: null,
        },
        data: {
          mauticContactId: contactId,
          contactNaam: (evidence?.kind === "B" ? f.company : "") || [f.firstname, f.lastname].filter(Boolean).join(" ") || f.company || undefined,
          contactEmail: f.email || undefined,
          contactTelefoon: f.mobile || f.phone || undefined,
          enrichmentStatus: null,
          enrichedAt: null,
        },
      });
      return { status: "linked", contactId, appointments: count.count } as const;
    },
    { timeout: 45000, maxWait: 5000, isolationLevel: "ReadCommitted" },
  );
}
