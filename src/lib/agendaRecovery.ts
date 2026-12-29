import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  contactWrite,
  creationKeys,
  reserveCreation,
  confirmedCreation,
} from "./contactWrite";
import {
  lookupRequests,
  resolveContact,
  checkWrite,
  verifyContact,
} from "./contactSaveRules";
import { mauticFetch } from "./mautic";
import { feedKey, maxAge, type Snapshot } from "./ical";
import { inspectCalendar } from "./icalOffice";
import { parseRwDate } from "./realworksDate";
import { readAgendaContactPreview } from "./agendaContactPreview";

type Tx = Prisma.TransactionClient;
type Evidence = {
  systemid: number;
  code: string;
  relationId: string;
  html: string;
  kind: string;
  start: string;
  end: string;
  type: string;
};
type Fields = Record<string, string>;
const digit = /^[1-9]\d{0,17}$/;
const hash = (v: string) =>
  createHash("sha256").update(v.toLowerCase().trim()).digest("hex");
const time = () => Math.floor(Date.now() / 1000);
const ordinary =
  /^(Bestaande Bouw|Taxatie|Afspr\. daar|Afspr\. hier|Verkoopgesprek|Waardebepaling|Aankoopgesprek)$/i;
export function isRecoveryKind(v: unknown) {
  return typeof v === "string" && ordinary.test(v);
}
export function recoveryPerson(e: Evidence, address: string) {
  if (
    !address.trim() ||
    !isRecoveryKind(e.type) ||
    e.kind !== "P" ||
    !digit.test(e.code) ||
    !digit.test(e.relationId) ||
    e.html.length > 5000
  )
    return;
  const html =
    e.type === "Taxatie" && e.html.startsWith("<b>" + address + "</b>")
      ? "<b>Taxatie: " + address + "</b><br>" + e.html
      : e.html;
  const p = readAgendaContactPreview(html, e.type, address, "Definitief", "P");
  if (
    !p?.firstname ||
    !p.lastname ||
    p.company ||
    p.phone ||
    !p.mobile ||
    !p.email ||
    !/^([a-z0-9._+%-]+)@[a-z0-9.-]+\.[a-z]{2,}$/i.test(p.email) ||
    /^(info|contact|receptie|administratie|secretariaat|office|balie|verkoop|noreply|no-reply|mail)@/i.test(
      p.email,
    ) ||
    !/(?:^|<br\s*\/?>)\s*(de heer|mevrouw|dhr\.|mevr\.)\s+/i.test(html)
  )
    return;
  const mobile = p.mobile.replace(/[(). -]/g, "").replace(/^(?:0031|0)/, "+31");
  if (!/^\+316\d{8}$/.test(mobile)) return;
  return {
    firstname: p.firstname,
    lastname: p.lastname,
    mobile,
    email: p.email,
    realworks_code: e.code,
    systemid: e.relationId,
  };
}

type Card = {
  contact_id: number;
  permitted: number | bigint;
  sid_key: string | null;
  code_key: string | null;
  email_key: string | null;
  mobile_key: string | null;
  phone_key: string | null;
  first_key: string | null;
  last_key: string | null;
  stamp: string;
};
export function decideRecovery(f: Fields, rows: Card[]) {
  if (rows.length === 0) return "create";
  if (rows.length !== 1) return "review";
  const c = rows[0];
  if (
    Number(c.permitted) !== 1 ||
    c.email_key !== hash(f.email) ||
    ![c.mobile_key, c.phone_key].includes(hash(f.mobile.slice(-9))) ||
    c.last_key !== hash(f.lastname) ||
    c.first_key !== hash(f.firstname)
  )
    return "review";
  if (c.sid_key === hash(f.systemid) && c.code_key === hash(f.realworks_code))
    return "exact";
  if (!c.sid_key && !c.code_key) return "appointment";
  return "review";
}
async function candidates(tx: Tx, f: Fields) {
  const sid = hash(f.systemid),
    code = hash(f.realworks_code),
    phone = hash(f.mobile.slice(-9));
  // Include archived cards, legacy reversed identifiers, shared phones and namesakes.
  return tx.$queryRaw<Card[]>`
 SELECT * FROM dv_agenda_card WHERE sid_key IN (${sid},${code}) OR code_key IN (${sid},${code})
 OR email_key=${hash(f.email)} OR phone_key=${phone} OR mobile_key=${phone}
 OR last_key=${hash(f.lastname)}
 LIMIT 2`;
}
async function api(url: string, options: RequestInit = {}) {
  const u = new URL(url);
  if (
    u.origin !== "https://connect.devreemakelaardij.nl" ||
    !u.pathname.startsWith("/api/contacts")
  )
    throw Error("Ongeldige route");
  const r = await mauticFetch(u.pathname + u.search, {
    ...options,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    redirect: "error",
  });
  return { statusCode: r.status, body: await r.json() };
}
async function plan(f: Fields) {
  const replies = await Promise.all(lookupRequests(f).map((q) => api(q.url)));
  return resolveContact(f, replies, Object.keys(f));
}

export async function recoverAppointment(e: Evidence, dry = false) {
  return contactWrite(async (tx) => {
    const now = time();
    const snap = await tx.appSetting.findUnique({ where: { key: feedKey } });
    const feed = snap?.value as unknown as Snapshot | undefined;
    const slot = feed?.slots.find((s) => s[0] === e.systemid);
    if (
      !feed ||
      !slot ||
      feed.at > now + 30 ||
      now - feed.at >= maxAge ||
      slot[1] < now ||
      slot[1] > now + 30 * 86400 ||
      parseRwDate(e.start)?.getTime() !== slot[1] * 1000 ||
      parseRwDate(e.end)?.getTime() !== slot[2] * 1000
    )
      return "changed";
    await tx.$queryRaw`SELECT id FROM agenda_afspraken WHERE systemid=${e.systemid} FOR UPDATE`;
    const a = await tx.agendaAfspraak.findUnique({
      where: { systemid: e.systemid },
    });
    if (
      !a ||
      a.aginactive !== false ||
      a.agstatus !== "Definitief" ||
      a.employeeEmployeeid !== 756270 ||
      a.agtype !== e.type ||
      a.agrcode !== e.code ||
      a.relationRelationid !== e.relationId ||
      a.agbegin?.getTime() !== slot[1] * 1000 ||
      a.agend?.getTime() !== slot[2] * 1000
    )
      return "changed";
    if (a.mauticContactId) return "linked";
    if (
      a.contactNaam != null ||
      a.contactEmail != null ||
      a.contactTelefoon != null ||
      a.leadId != null ||
      (a.enrichmentStatus != null &&
        !["ok", "no_project"].includes(a.enrichmentStatus))
    )
      return "review";
    const f = recoveryPerson(e, a.agdescr || "");
    if (!f) return "review";
    const proof = "agenda.ical.proof." + a.systemid;
    if (await tx.appSetting.findUnique({ where: { key: proof } }))
      return "review";
    const rows = await candidates(tx, f);
    const choice = decideRecovery(f, rows);
    if (choice === "review") return "review";
    const id = rows[0]?.contact_id ?? -1;
    const guards = await tx.$queryRaw<{ blocked: number }[]>`SELECT
   EXISTS(SELECT 1 FROM realworks_sync_quarantine WHERE status='open' AND (rcode=${e.code} OR systemid=${e.relationId} OR email=${f.email}))
   OR EXISTS(SELECT 1 FROM realworks_tasks WHERE realworksRelationId=${e.relationId} AND fieldName='field1' AND NOT (fieldValue <=> ${String(id)}))
   OR EXISTS(SELECT 1 FROM realworks_searchers WHERE relationSystemId=${e.relationId} OR mauticContactId=${id} OR clientEmail=${f.email})
   OR EXISTS(SELECT 1 FROM office_reviews WHERE (contactId=${id} AND state='rust') OR (appointmentId=${a.id} AND kind IN ('pause','check','wait','promise')))
   OR EXISTS(SELECT 1 FROM agenda_afspraken WHERE (agrcode=${e.code} OR relationRelationid=${e.relationId})
     AND (NOT(agrcode <=> ${e.code}) OR NOT(relationRelationid <=> ${e.relationId}) OR (mauticContactId IS NOT NULL AND mauticContactId<>${id}) OR enrichmentStatus='needs_review'))
   AS blocked`;
    if (guards.length !== 1 || Number(guards[0].blocked) !== 0) return "review";
    const keys = creationKeys([
      "sys:" + f.systemid,
      "rw:" + f.realworks_code,
      "mail:" + f.email,
      "phone:" + f.mobile,
    ]);
    if (await tx.appSetting.findFirst({ where: { key: { in: keys } } }))
      return "review";
    const { result } = await inspectCalendar(tx, {
      at: feed.at,
      slots: [slot],
    });
    const item = result[0];
    if (!item || !["Relatie controleren", "Aanvullend"].includes(item.reason))
      return "review";
    if (choice === "exact") return item.contact === id ? "awaiting_ical" : "review"; // Existing iCal job links the appointment.
    if (item.contact) return "review";
    const p = await plan(f);
    if (p.status === "error") return "review";
    if (choice === "appointment") {
      if (
        p.mauticContactId !== id ||
        p.matchStrategy !== "email" ||
        p.method !== "PATCH"
      )
        return "review";
      if (dry) return "would_link";
      // Never PATCH a contact or write an ID back to Realworks from agenda evidence.
      await tx.appSetting.create({
        data: {
          key: proof,
          value: {
            appointment: a.id,
            contact: id,
            kind: "P",
            code: e.code,
            sid: e.relationId,
            start: slot[1],
            end: slot[2],
            type: e.type,
            stamp: rows[0].stamp,
            source: "day_email_mobile_name",
            checked: now,
          },
        },
      });
      const verified = await tx.$queryRaw<
        { contact_id: number }[]
      >`SELECT contact_id FROM dv_agenda_checked WHERE appointment_id=${a.id}`;
      if (verified.length !== 1 || verified[0].contact_id !== id)
        throw Error("Koppeling gewijzigd");
      return "awaiting_ical";
    }
    if (p.method !== "POST" || p.mauticContactId || p.matchStrategy !== "new")
      return "review";
    if (dry) return "would_create";
    if ((await candidates(tx, f)).length) return "review";
    await reserveCreation(keys);
    const w = checkWrite(
      await api(p.url, { method: "POST", body: JSON.stringify(p.fields) }),
      p,
    );
    if (w.status === "error") throw Error("Aanmaak onbevestigd");
    const check = verifyContact(await api(w.url), w);
    const after = await candidates(tx, f);
    if (
      check.status !== "ok" ||
      decideRecovery(f, after) !== "exact" ||
      after[0].contact_id !== check.mauticContactId
    )
      throw Error("Identiteit onbevestigd");
    await tx.appSetting.create({
      data: {
        key: "agenda.ical.created." + a.systemid + "." + check.mauticContactId,
        value: {
          appointment: a.id,
          contact: check.mauticContactId,
          source: "day_verified",
          checked: now,
        },
      },
    });
    await confirmedCreation(tx, keys);
    return "created";
  });
}
