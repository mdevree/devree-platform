import { uniqueCodes } from "@/lib/agendaProject";
import { after, NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { eligibleViewing, reconcileViewingContact, type ViewingEvidence } from "@/lib/viewingContactImport";
import { parseRwDate } from "@/lib/realworksDate";

interface RealworksItem {
  systemid: number;
  agowner?: string;
  agcode?: string;
  agdescr?: string;
  agtype?: string;
  agstatus?: string;
  agbegin?: string;
  agend?: string;
  aglocation?: string;
  agobjcode?: string;
  agrcode?: string;
  relation_relationid?: string | number;
  agrtype?: string;
  viewing_block?: boolean | number | string | null;
  html_content?: string;
  employee_employeeid?: number;
  medewerker_fullname?: string;
  agmemo?: string;
  agintratext?: string;
  agallday?: boolean | number | string | null;
  aginactive?: boolean | number | string | null;
  alastupd?: string;
}

function boolOrNull(value: boolean | number | string | null | undefined): boolean | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const normalized = value.toLowerCase().trim();
  if (["1", "true", "ja", "yes"].includes(normalized)) return true;
  if (["0", "false", "nee", "no"].includes(normalized)) return false;
  return null;
}

function identityValue(value: string | number | null | undefined): string | null {
  const normalized = value == null ? "" : String(value).trim();
  return normalized || null;
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorized(req)))
    return NextResponse.json({ error: "Niet geautoriseerd" }, { status: 401 });

  const body = await req.json();
  const items: RealworksItem[] = body.agenda ?? body;

  if (!Array.isArray(items) || items.length === 0)
    return NextResponse.json({ changed: [] });

  // Haal bestaande records op voor deze systemids
  const systemids = items.map((i) => i.systemid);
  const existing = await prisma.agendaAfspraak.findMany({
    where: { systemid: { in: systemids } },
    select: { systemid: true, alastupd: true, gcalEventId: true, agrcode: true, relationRelationid: true, projectId:true, agobjcode:true },
  });
  const existingMap = new Map(existing.map((e) => [e.systemid, e]));

  const codes = [...new Set(items.flatMap(i=>i.agobjcode?[i.agobjcode]:[]))];
  const projects = uniqueCodes(codes.length ? await prisma.project.findMany({
    where:{realworksId:{in:codes}}, select:{id:true, realworksId:true,cancelledAt:true,projectStatus:true,type:true},
  }) : []);
  const changed: RealworksItem[] = [];
  const pendingContacts = new Map<number, ViewingEvidence | undefined>();

  for (const item of items) {
    const prev = existingMap.get(item.systemid);
    const isNew = !prev;
    const isUpdated = prev && prev.alastupd !== item.alastupd;
    // Een ontbrekend veld uit de compacte agenda is geen verwijdering.
    const relationProvided = item.relation_relationid !== undefined && item.agrcode !== undefined;
    const partialConflict = !relationProvided && prev && (
      (item.agrcode!==undefined && identityValue(prev.agrcode)!==identityValue(item.agrcode)) ||
      (item.relation_relationid!==undefined && identityValue(prev.relationRelationid)!==identityValue(item.relation_relationid)));
    const projectId = item.agobjcode ? projects.get(item.agobjcode)?.id : undefined;
    const contactIdentityChanged = Boolean(
      prev && relationProvided &&
      (identityValue(prev.agrcode) !== identityValue(item.agrcode) ||
        identityValue(prev.relationRelationid) !== identityValue(item.relation_relationid))
    );
    const resetContactEnrichment = (contactIdentityChanged || partialConflict)
      ? {
          contactNaam: null,
          contactEmail: null,
          contactTelefoon: null,
          mauticContactId: null,
          leadId: null,
          enrichedAt: null,
          enrichmentStatus: partialConflict ? "needs_review" : null,
          cheatsheetStatus: null,
          cheatsheetPath: null,
          cheatsheetUrl: null,
          cheatsheetGeneratedAt: null,
        }
      : {};

    if (isNew || isUpdated) changed.push(item);

    const saved = await prisma.agendaAfspraak.upsert({
      where: { systemid: item.systemid },
      create: {
        systemid: item.systemid,
        agowner: item.agowner,
        agcode: item.agcode,
        agdescr: item.agdescr,
        agtype: item.agtype,
        agstatus: item.agstatus,
        agbegin: parseRwDate(item.agbegin),
        agend: parseRwDate(item.agend),
        aglocation: item.aglocation,
        agobjcode: item.agobjcode,
        projectId,
        agrcode: item.agrcode,
        relationRelationid: item.relation_relationid != null ? String(item.relation_relationid) : null,
        employeeEmployeeid: item.employee_employeeid,
        medewerkerFullname: item.medewerker_fullname,
        agmemo: item.agmemo,
        agintratext: item.agintratext,
        agallday: boolOrNull(item.agallday),
        aginactive: boolOrNull(item.aginactive),
        alastupd: item.alastupd,
      },
      update: {
        agowner: item.agowner,
        agcode: item.agcode,
        agdescr: item.agdescr,
        agtype: item.agtype,
        agstatus: item.agstatus,
        agbegin: item.agbegin===undefined ? undefined : parseRwDate(item.agbegin),
        agend: item.agend===undefined ? undefined : parseRwDate(item.agend),
        aglocation: item.aglocation,
        agobjcode: item.agobjcode,
        agrcode: partialConflict ? null : relationProvided ? item.agrcode : undefined,
        relationRelationid: partialConflict ? null : !relationProvided ? undefined : item.relation_relationid != null ? String(item.relation_relationid) : null,
        employeeEmployeeid: item.employee_employeeid,
        medewerkerFullname: item.medewerker_fullname,
        agmemo: item.agmemo,
        agintratext: item.agintratext,
        agallday: item.agallday===undefined ? undefined : boolOrNull(item.agallday),
        aginactive: item.aginactive===undefined ? undefined : boolOrNull(item.aginactive),
        alastupd: item.alastupd,
        ...resetContactEnrichment,
      },
    });
    if (projectId && !saved.projectId && !saved.aginactive) {
      await prisma.agendaAfspraak.updateMany({
        where:{id:saved.id, projectId:null, agobjcode:item.agobjcode,updatedAt:saved.updatedAt},
        data:{projectId},
      });
    }
    if (relationProvided && !saved.mauticContactId && eligibleViewing(saved) && !boolOrNull(item.viewing_block)) {
      // A day view can supply contact details even when Realworks has not changed the appointment.
      const preview: ViewingEvidence | undefined = (item.agrtype === "P" || item.agrtype === "B") && typeof item.html_content === "string" &&
        item.html_content.length <= 5000 && /Email:/i.test(item.html_content)
        ? { code: saved.agrcode!, relationId: saved.relationRelationid!, html: item.html_content, kind: item.agrtype }
        : undefined;
      if (preview || isNew || isUpdated || contactIdentityChanged) pendingContacts.set(saved.systemid, preview);
    }
  }

  if (pendingContacts.size) {
    after(async () => {
      for (const [systemid, preview] of pendingContacts) {
        try {
          await reconcileViewingContact(systemid, preview);
        } catch {
          console.warn("Mautic-koppeling uitgesteld voor afspraak", systemid);
        }
      }
    });
  }

  return NextResponse.json({
    received: items.length,
    changed: changed.length,
    items: changed,
  });
}
