import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { contactWrite } from "@/lib/contactWrite";
import { getContactFull, verifyViewingRelation, updateContact } from "@/lib/mautic";
import { koppelAfspraakAanLead } from "@/lib/kijkerKoppeling";
import { isBezichtigingType } from "@/lib/agendaEnrich";

const AMSTERDAM_TIME_ZONE = "Europe/Amsterdam";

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
  afspraak: { agdescr: string | null; aglocation: string | null }
): string | null {
  return buildWoningAdres(project) ?? afspraak.agdescr ?? afspraak.aglocation ?? null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });
  }

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const contactId = Number(body.contactId);

  if (!Number.isInteger(contactId) || contactId <= 0) {
    return NextResponse.json({ error: "contactId is verplicht" }, { status: 400 });
  }

  const conflict = (error:string) => NextResponse.json({error}, {status:409});
  const result = await contactWrite(async tx => {
    await tx.$queryRaw`SELECT id FROM agenda_afspraken WHERE id=${id} FOR UPDATE`;
    const afspraak = await tx.agendaAfspraak.findUnique({where:{id}});
    if (!afspraak) return NextResponse.json({error:"Afspraak niet gevonden"}, {status:404});
    if (afspraak.updatedAt.toISOString() !== body.updatedAt ||
        (afspraak.mauticContactId && afspraak.mauticContactId !== contactId))
      return conflict("De afspraak of gekoppelde relatie is gewijzigd. Open de afspraak opnieuw.");
    if (await tx.appSetting.findUnique({where:{key:"agenda.ical.proof."+afspraak.systemid}}))
      return conflict("Deze afspraak heeft een afzonderlijk gecontroleerde relatie. Controleer eerst de bronkaarten.");

    const contact = await getContactFull(contactId);
    if (!contact || contact.id !== contactId)
      return NextResponse.json({error:"Mautic-contact niet gevonden"}, {status:404});
    const code = afspraak.agrcode;
    const sid = afspraak.relationRelationid;
    if ((code && contact.realworksCode && contact.realworksCode !== code) ||
        (sid && contact.realworksSystemId && contact.realworksSystemId !== sid))
      return conflict("De relatiecodes conflicteren. Controleer eerst beide kaarten.");
    if (code || sid) {
      try {
        await verifyViewingRelation(code, sid, contactId);
      } catch {
        return conflict("De combinatie van beide Realworks-nummers kon niet worden bevestigd.");
      }
    }
    if (code && !contact.realworksCode) {
      if (!await updateContact(contactId, {realworks_code:code}))
        return conflict("Relatiecode niet bevestigd.");
      const readback=await getContactFull(contactId);
      if (readback?.id!==contactId || readback.realworksCode!==code ||
          readback.realworksSystemId!==contact.realworksSystemId)
        return conflict("De relatiecode is niet eenduidig teruggelezen. Controleer de kaart.");
    }

    return tx.agendaAfspraak.update({
      where: {id, updatedAt:afspraak.updatedAt, mauticContactId:afspraak.mauticContactId,
        agrcode:code, relationRelationid:sid},
      data: {
        contactNaam: `${contact.firstname} ${contact.lastname}`.trim() || contact.email || afspraak.contactNaam,
        contactEmail: contact.email ?? afspraak.contactEmail,
        contactTelefoon: contact.mobile ?? contact.phone ?? afspraak.contactTelefoon,
        mauticContactId: contactId,
        enrichedAt: new Date(),
        enrichmentStatus: afspraak.projectId ? "ok" : "no_project",
      },
      include: {project:{select:{id:true,name:true,woningAdres:true,woningPostcode:true,woningPlaats:true}}},
    });
  });
  if (result instanceof NextResponse) return result;
  const updated=result;
  await koppelAfspraakAanLead(updated);

  const afspraakAdres = buildAfspraakAdres(updated.project, updated);
  const fields: Record<string, string | number | null> = {
    afspraak_type: updated.agtype ?? null,
    volgende_afspraak_datum: formatMauticDateTime(updated.agbegin),
    volgende_afspraak_status: updated.aginactive ? "geannuleerd" : "gepland",
  };

  if (afspraakAdres) {
    fields.woning_adres = afspraakAdres;
  }
  if (isBezichtigingType(updated.agtype)) {
    fields.bezichtiging_adres = afspraakAdres;
    fields.bezichtiging_datum = formatMauticDateTime(updated.agbegin);
  }

  await updateContact(contactId, fields);

  return NextResponse.json({ success: true, afspraak: updated });
}

