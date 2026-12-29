import { DuplicateProject, InvalidCode, guardCreation, objectCode } from "@/lib/projectDuplicates";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { managedSaleStage } from "@/lib/saleStages";
import { logChange } from "@/lib/office/audit";
import { auth } from "@/lib/auth";
import { saveProjectFields, stageError } from "@/lib/verbalAgreement";
import { isAuthorized } from "@/lib/apiAuth";
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from "@/lib/projectTypes";

function nonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * GET /api/projecten
 * Haal projecten op met filters
 * Query params:
 * - type: VERKOOP | AANKOOP | TAXATIE
 * - status: exacte ProjectStatus enum waarde
 * - statusGroup: lead | expected | active | terminal
 * - search: zoekterm
 * - page, limit: paginatie
 */
export async function GET(request: NextRequest) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const searchParams = request.nextUrl.searchParams;
  const type = searchParams.get("type");
  const status = searchParams.get("status");
  const statusGroup = searchParams.get("statusGroup");
  const search = searchParams.get("search");
  const page = parseInt(searchParams.get("page") || "1");
  const limit = parseInt(searchParams.get("limit") || "50");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = {};

  if (type) {
    where.type = type;
  }

  if (statusGroup === "lead") {
    where.projectStatus = "LEAD";
  } else if (statusGroup === "expected") {
    where.projectStatus = "MONDELING_AKKOORD";
    where.cancelledAt = null;
    if (!type) where.type = "VERKOOP";
  } else if (statusGroup === "active") {
    where.projectStatus = { in: ACTIVE_STATUSES };
  } else if (statusGroup === "terminal") {
    where.projectStatus = { in: TERMINAL_STATUSES };
  } else if (status) {
    // Probeer eerst als nieuwe enum status, anders legacy string status
    if (status === status.toUpperCase()) {
      where.projectStatus = status;
    } else {
      where.status = status;
      if (status === "lead") where.AND = [{ OR: [
        { projectStatus: null }, { projectStatus: { not: "MONDELING_AKKOORD" } },
      ] }];
    }
  }

  if (search) {
    where.OR = [
      { name: { contains: search } },
      { realworksId: { contains: search } },
      { address: { contains: search } },
      { woningAdres: { contains: search } },
      { contactName: { contains: search } },
      { contactEmail: { contains: search } },
    ];
  }

  const [projects, total] = await Promise.all([
    prisma.project.findMany({
      where,
      include: {
        _count: { select: { tasks: true, calls: true } },
        calls: { select: { id: true, _count: { select: { notes: true } } } },
        tasks: { select: { totalTimeSpent: true } },
        contacts: { select: { id: true, mauticContactId: true, role: true } },
      },
      orderBy: [{ updatedAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.project.count({ where }),
  ]);

  const projectsWithTime = projects.map((p) => ({
    ...p,
    totalTimeSpent: p.tasks.reduce((sum, t) => sum + t.totalTimeSpent, 0),
    tasks: undefined,
  }));

  return NextResponse.json({
    projects: projectsWithTime,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

/**
 * POST /api/projecten
 * Maak een nieuw project aan
 */
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const data = await request.json();

  if (!data.name) {
    return NextResponse.json(
      { error: "Projectnaam is verplicht" },
      { status: 400 }
    );
  }

  const waiting = data.projectStatus === "MONDELING_AKKOORD";
  if (managedSaleStage(data.projectStatus) && (data.type || "VERKOOP") !== "VERKOOP") {
    return NextResponse.json({ error: "Deze fase hoort bij verkoop." }, { status: 400 });
  }
  if (waiting && (data.type || "VERKOOP") !== "VERKOOP") {
    return NextResponse.json({ error: "Mondeling akkoord kan alleen bij verkoop." }, { status: 400 });
  }
  let project;
  try {
    project = await prisma.$transaction(async tx => {
      await guardCreation(tx,data,data.separateFrom);
      const created = await tx.project.create({
        data: {
          name: data.name,
          description: data.description || null,
          // Nieuw type-systeem
          type: data.type || "VERKOOP",
          projectStatus: data.projectStatus || "LEAD",
          verbalAgreementAt: waiting ? new Date() : null,
          // Legacy status (backward-compat voor bestaande code)
          status: data.status || "lead",
          // Verkoopstart
          verkoopstart: data.verkoopstart || null,
          startdatum: data.startdatum ? new Date(data.startdatum) : null,
          startReden: data.startReden || null,
          // Legacy velden
          address: data.address || null,
          notionPageId: data.notionPageId || null,
          mauticContactId: data.mauticContactId || null,
          realworksId: objectCode(data.realworksId),
          contactName: data.contactName || null,
          contactPhone: data.contactPhone || null,
          contactEmail: data.contactEmail || null,
          // Woning
          woningAdres: data.woningAdres || null,
          woningPostcode: data.woningPostcode || null,
          woningPlaats: data.woningPlaats || null,
          kadGemeente: data.kadGemeente || null,
          kadSectie: data.kadSectie || null,
          kadNummer: data.kadNummer || null,
          kadGrootte: data.kadGrootte || null,
          woningOppervlakte: data.woningOppervlakte || null,
          // Commercieel
          vraagprijs: data.vraagprijs ? parseInt(data.vraagprijs) : null,
          courtagePercentage: data.courtagePercentage ? parseFloat(data.courtagePercentage) : null,
          aanvaarding: data.aanvaarding || null,
          verkoopmethode: data.verkoopmethode || null,
          bijzondereAfspraken: data.bijzondereAfspraken || null,
          // Kosten
          kostenPubliciteit: data.kostenPubliciteit ?? null,
          kostenEnergielabel: data.kostenEnergielabel ?? null,
          kostenJuridisch: data.kostenJuridisch ?? null,
          kostenBouwkundig: data.kostenBouwkundig ?? null,
          kostenIntrekking: data.kostenIntrekking ?? null,
          kostenBedenktijd: data.kostenBedenktijd ?? null,
        },
        include: {
          _count: { select: { tasks: true, calls: true } },
        },
      });
      if (waiting) await logChange(tx, "project", created.id, session.user?.id ?? "kantoor",
        "Mondeling akkoord geregistreerd", null, created);
      return created;
    }, { isolationLevel:"Serializable" });
  } catch (error) {
    if (error instanceof DuplicateProject) return NextResponse.json({error:error.message,check:error.check},{status:409});
    if (error instanceof InvalidCode) return NextResponse.json({error:"Controleer de Realworks-code en het type opdracht."},{status:400});
    const message=stageError(error);
    if(message) return NextResponse.json({error:message},{status:409});
    throw error;
  }

  return NextResponse.json({ success: true, project }, { status: 201 });
}

/**
 * PATCH /api/projecten
 * Werk een project bij
 */
export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const data = await request.json();

  if (!data.id) {
    return NextResponse.json(
      { error: "Project ID is verplicht" },
      { status: 400 }
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = {};

  // Basis
  if (data.name !== undefined) updateData.name = data.name;
  if (data.description !== undefined) updateData.description = data.description;
  // Nieuw type-systeem
  if (data.type !== undefined) updateData.type = data.type;
  if (data.projectStatus === "GEANNULEERD" || data.status === "geannuleerd") {
    return NextResponse.json({ error: "Gebruik Project annuleren om de reden vast te leggen." }, { status: 400 });
  }
  if (data.projectStatus !== undefined) updateData.projectStatus = data.projectStatus;
  // Legacy status
  if (data.status !== undefined) updateData.status = data.status;
  // Verkoopstart
  if (data.verkoopstart !== undefined) updateData.verkoopstart = data.verkoopstart;
  if (data.startdatum !== undefined) updateData.startdatum = data.startdatum ? new Date(data.startdatum) : null;
  if (data.startReden !== undefined) updateData.startReden = data.startReden;
  // Legacy velden
  if (data.address !== undefined) updateData.address = data.address;
  if (data.notionPageId !== undefined) updateData.notionPageId = data.notionPageId;
  if (data.mauticContactId !== undefined) updateData.mauticContactId = data.mauticContactId;
  if (data.realworksId !== undefined) updateData.realworksId = data.realworksId;
  if (data.contactName !== undefined) updateData.contactName = data.contactName;
  if (data.contactPhone !== undefined) updateData.contactPhone = data.contactPhone;
  if (data.contactEmail !== undefined) updateData.contactEmail = data.contactEmail;
  // Woning
  if (data.woningAdres !== undefined) updateData.woningAdres = data.woningAdres;
  if (data.woningPostcode !== undefined) updateData.woningPostcode = data.woningPostcode;
  if (data.woningPlaats !== undefined) updateData.woningPlaats = data.woningPlaats;
  if (data.kadGemeente !== undefined && nonEmptyString(data.kadGemeente)) updateData.kadGemeente = nonEmptyString(data.kadGemeente);
  if (data.kadSectie !== undefined && nonEmptyString(data.kadSectie)) updateData.kadSectie = nonEmptyString(data.kadSectie);
  if (data.kadNummer !== undefined && nonEmptyString(data.kadNummer)) updateData.kadNummer = nonEmptyString(data.kadNummer);
  if (data.kadGrootte !== undefined && nonEmptyString(data.kadGrootte)) updateData.kadGrootte = nonEmptyString(data.kadGrootte);
  if (data.woningOppervlakte !== undefined) updateData.woningOppervlakte = data.woningOppervlakte;
  // Commercieel
  if (data.vraagprijs !== undefined) updateData.vraagprijs = data.vraagprijs !== "" && data.vraagprijs != null ? parseInt(data.vraagprijs) : null;
  if (data.courtagePercentage !== undefined) updateData.courtagePercentage = data.courtagePercentage !== "" && data.courtagePercentage != null ? parseFloat(data.courtagePercentage) : null;
  if (data.aanvaarding !== undefined) updateData.aanvaarding = data.aanvaarding || null;
  if (data.verkoopmethode !== undefined) updateData.verkoopmethode = data.verkoopmethode || null;
  if (data.bijzondereAfspraken !== undefined) updateData.bijzondereAfspraken = data.bijzondereAfspraken;
  // Kosten — lege strings naar null, getallen parsen
  if (data.kostenPubliciteit !== undefined) updateData.kostenPubliciteit = data.kostenPubliciteit !== "" && data.kostenPubliciteit != null ? parseInt(data.kostenPubliciteit) : null;
  if (data.kostenEnergielabel !== undefined) updateData.kostenEnergielabel = data.kostenEnergielabel !== "" && data.kostenEnergielabel != null ? parseInt(data.kostenEnergielabel) : null;
  if (data.kostenJuridisch !== undefined) updateData.kostenJuridisch = data.kostenJuridisch !== "" && data.kostenJuridisch != null ? parseInt(data.kostenJuridisch) : null;
  if (data.kostenBouwkundig !== undefined) updateData.kostenBouwkundig = data.kostenBouwkundig !== "" && data.kostenBouwkundig != null ? parseInt(data.kostenBouwkundig) : null;
  if (data.kostenIntrekking !== undefined) updateData.kostenIntrekking = data.kostenIntrekking !== "" && data.kostenIntrekking != null ? parseInt(data.kostenIntrekking) : null;
  if (data.kostenBedenktijd !== undefined) updateData.kostenBedenktijd = data.kostenBedenktijd !== "" && data.kostenBedenktijd != null ? parseInt(data.kostenBedenktijd) : null;
  // Aankooptarieven — null betekent platformdefault
  if (data.aankoopTariefVast !== undefined) updateData.aankoopTariefVast = data.aankoopTariefVast !== "" && data.aankoopTariefVast != null ? parseInt(data.aankoopTariefVast) : null;
  if (data.aankoopToeslagExtraWoning !== undefined) updateData.aankoopToeslagExtraWoning = data.aankoopToeslagExtraWoning !== "" && data.aankoopToeslagExtraWoning != null ? parseInt(data.aankoopToeslagExtraWoning) : null;
  if (data.aankoopMaxWoningen !== undefined) updateData.aankoopMaxWoningen = data.aankoopMaxWoningen !== "" && data.aankoopMaxWoningen != null ? parseInt(data.aankoopMaxWoningen) : null;
  if (data.aankoopKostenNietDoorzetten !== undefined) updateData.aankoopKostenNietDoorzetten = data.aankoopKostenNietDoorzetten !== "" && data.aankoopKostenNietDoorzetten != null ? parseInt(data.aankoopKostenNietDoorzetten) : null;
  if (data.aankoopWerkgebied !== undefined) updateData.aankoopWerkgebied = nonEmptyString(data.aankoopWerkgebied);

  let project;
  try {
    const actor = session.user?.id ?? null;
    project = await prisma.$transaction(tx =>
      saveProjectFields(tx, data.id, updateData, data.updatedAt, actor), { isolationLevel:"Serializable" });
  } catch (error) {
    if (error instanceof DuplicateProject) return NextResponse.json({error:error.message,check:error.check},{status:409});
    if (error instanceof InvalidCode) return NextResponse.json({error:"Controleer de Realworks-code en het type opdracht."},{status:400});
    const message = stageError(error);
    if (message) return NextResponse.json({ error: message }, { status: 409 });
    throw error;
  }

  // Backward-compat: als mauticContactId meegegeven, ook upserten in project_contacts
  if (data.mauticContactId) {
    await prisma.projectContact.upsert({
      where: {
        projectId_mauticContactId: {
          projectId: data.id,
          mauticContactId: data.mauticContactId,
        },
      },
      update: {},
      create: {
        projectId: data.id,
        mauticContactId: data.mauticContactId,
        role: "opdrachtgever",
      },
    });
  }

  return NextResponse.json({ success: true, project });
}

/**
 * DELETE /api/projecten
 * Verwijder een project (ontkoppelt taken en calls eerst)
 */
export async function DELETE(request: NextRequest) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await request.json();

  if (!id) {
    return NextResponse.json(
      { error: "Project ID is verplicht" },
      { status: 400 }
    );
  }

  await prisma.$transaction([
    prisma.task.updateMany({
      where: { projectId: id },
      data: { projectId: null },
    }),
    prisma.call.updateMany({
      where: { projectId: id },
      data: { projectId: null },
    }),
    prisma.project.delete({ where: { id } }),
  ]);

  return NextResponse.json({ success: true });
}
