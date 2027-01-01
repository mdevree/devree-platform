import { purchaseChecks } from "./buyer";
import { heldAppointments } from "./hold";
import type { FollowUpDraft } from "@prisma/client";
import { prisma } from "../prisma";
import { toWhatsAppJid } from "../phone";
import { getContactFull } from "../mautic";
import { verzamelSignals } from "../bezichtigingFollowUp";
import {
  readNextAppointment,
  readViewingNotes,
} from "../viewingFollowUpContext";
import { isIndividueleBezichtiging } from "../systemDataQuality";

export async function viewingSafeToRelease(d: FollowUpDraft) {
  if (!d.agendaAfspraakId || !d.mauticContactId || !d.recipientPhone)
    return false;
  if ((await purchaseChecks([d.mauticContactId])).size) return false;
  const a = await prisma.agendaAfspraak.findUnique({
    where: { id: d.agendaAfspraakId },
  });
  if (
    !a ||
    !a.agbegin ||
    a.agbegin >= d.createdAt ||
    a.aginactive ||
    a.agstatus !== "Definitief" ||
    !isIndividueleBezichtiging(a.agtype) ||
    a.mauticContactId !== d.mauticContactId ||
    a.projectId !== d.projectId
  )
    return false;
  const jid = toWhatsAppJid(d.recipientPhone);
  if (!jid || (a.contactTelefoon && toWhatsAppJid(a.contactTelefoon) !== jid))
    return false;
  const [contact, next, notes, s, handled] = await Promise.all([
    getContactFull(d.mauticContactId, AbortSignal.timeout(10000)),
    readNextAppointment(a, a.agbegin),
    readViewingNotes(d.mauticContactId, a.id, a.agbegin),
    verzamelSignals({ ...a, contactTelefoon: d.recipientPhone }),
    heldAppointments(prisma, [d]),
  ]);
  if (
    !contact ||
    contact.id !== d.mauticContactId ||
    ![contact.mobile, contact.phone].some(
      (x) => x && toWhatsAppJid(x) === jid,
    ) ||
    next ||
    handled.size ||
    s.actieveAiCallJob
  )
    return false;
  return ![
    notes.latest?.at,
    s.laatsteEmailSendAt,
    s.laatsteAnsweredCallAt,
    s.laatsteWaInboundAt,
    s.laatsteWaOutboundAt,
    s.anderDraftVoorContactAt,
  ].some((t) => t && t >= d.createdAt);
}
