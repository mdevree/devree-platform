import { DuplicateProject, InvalidCode } from "@/lib/projectDuplicates";
import { calculatePromotion, RATES } from "@/lib/promotion";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { saveProjectFields, stageError } from "@/lib/verbalAgreement";
import { apiActor, isAuthorized } from "@/lib/apiAuth";

function nonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * GET /api/projecten/[id]
 * Haal een enkel project op met alle taken en calls
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;

  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      hypotheekAdviseur: { select: { id: true, naam: true, bedrijf: true } },
      contacts: {
        orderBy: { addedAt: "asc" },
      },
      proposals: {
        include: {
          events: {
            orderBy: { createdAt: "desc" },
            take: 50,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      },
      tasks: {
        include: {
          assignee: { select: { id: true, name: true, role: true } },
          creator: { select: { id: true, name: true } },
        },
        orderBy: [{ status: "asc" }, { priority: "desc" }, { createdAt: "desc" }],
      },
      calls: {
        include: {
          _count: { select: { notes: true } },
        },
        orderBy: { timestamp: "desc" },
        take: 50,
      },
    },
  });

  if (!project) {
    return NextResponse.json(
      { error: "Project niet gevonden" },
      { status: 404 }
    );
  }

  return NextResponse.json({ project });
}

/**
 * PATCH /api/projecten/[id]
 * Werk een enkel veld of meerdere velden bij
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const data = await request.json();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: any = {};

  if (data.promotionChoice !== undefined) {
    const current = await prisma.project.findUnique({ where: { id }, select: { type: true } });
    if (current?.type !== "VERKOOP") return NextResponse.json({ error: "Promotiepakketten zijn alleen voor verkoopprojecten." }, { status: 400 });
    try {
      updateData.promotion = calculatePromotion(RATES, data.promotionChoice?.funda, data.promotionChoice?.photography);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Ongeldige pakketkeuze" }, { status: 400 });
    }
  }

  if (data.name !== undefined) updateData.name = data.name;
  if (data.description !== undefined) updateData.description = data.description;
  if (data.type !== undefined) updateData.type = data.type;
  if (data.projectStatus === "GEANNULEERD" || data.status === "geannuleerd") {
    return NextResponse.json({ error: "Gebruik Project annuleren om de reden vast te leggen." }, { status: 400 });
  }
  if (data.projectStatus !== undefined) updateData.projectStatus = data.projectStatus;
  if (data.status !== undefined) updateData.status = data.status;
  if (data.verkoopstart !== undefined) updateData.verkoopstart = data.verkoopstart;
  if (data.startdatum !== undefined) updateData.startdatum = data.startdatum ? new Date(data.startdatum) : null;
  if (data.startReden !== undefined) updateData.startReden = data.startReden;
  if (data.address !== undefined) updateData.address = data.address;
  if (data.contactName !== undefined) updateData.contactName = data.contactName;
  if (data.contactPhone !== undefined) updateData.contactPhone = data.contactPhone;
  if (data.contactEmail !== undefined) updateData.contactEmail = data.contactEmail;
  if (data.realworksId !== undefined) updateData.realworksId = data.realworksId;
  if (data.woningAdres !== undefined) updateData.woningAdres = data.woningAdres;
  if (data.woningPostcode !== undefined) updateData.woningPostcode = data.woningPostcode;
  if (data.woningPlaats !== undefined) updateData.woningPlaats = data.woningPlaats;
  if (data.kadGemeente !== undefined && nonEmptyString(data.kadGemeente)) updateData.kadGemeente = nonEmptyString(data.kadGemeente);
  if (data.kadSectie !== undefined && nonEmptyString(data.kadSectie)) updateData.kadSectie = nonEmptyString(data.kadSectie);
  if (data.kadNummer !== undefined && nonEmptyString(data.kadNummer)) updateData.kadNummer = nonEmptyString(data.kadNummer);
  if (data.kadGrootte !== undefined && nonEmptyString(data.kadGrootte)) updateData.kadGrootte = nonEmptyString(data.kadGrootte);
  if (data.woningOppervlakte !== undefined) updateData.woningOppervlakte = data.woningOppervlakte;
  if (data.vraagprijs !== undefined) updateData.vraagprijs = data.vraagprijs !== "" && data.vraagprijs != null ? parseInt(data.vraagprijs) : null;
  if (data.courtagePercentage !== undefined) updateData.courtagePercentage = data.courtagePercentage !== "" && data.courtagePercentage != null ? parseFloat(data.courtagePercentage) : null;
  if (data.aanvaarding !== undefined) updateData.aanvaarding = data.aanvaarding || null;
  if (data.verkoopmethode !== undefined) updateData.verkoopmethode = data.verkoopmethode || null;
  if (data.bijzondereAfspraken !== undefined) updateData.bijzondereAfspraken = data.bijzondereAfspraken;
  if (data.kostenPubliciteit !== undefined) updateData.kostenPubliciteit = data.kostenPubliciteit !== "" && data.kostenPubliciteit != null ? parseInt(data.kostenPubliciteit) : null;
  if (data.kostenEnergielabel !== undefined) updateData.kostenEnergielabel = data.kostenEnergielabel !== "" && data.kostenEnergielabel != null ? parseInt(data.kostenEnergielabel) : null;
  if (data.kostenJuridisch !== undefined) updateData.kostenJuridisch = data.kostenJuridisch !== "" && data.kostenJuridisch != null ? parseInt(data.kostenJuridisch) : null;
  if (data.kostenBouwkundig !== undefined) updateData.kostenBouwkundig = data.kostenBouwkundig !== "" && data.kostenBouwkundig != null ? parseInt(data.kostenBouwkundig) : null;
  if (data.kostenIntrekking !== undefined) updateData.kostenIntrekking = data.kostenIntrekking !== "" && data.kostenIntrekking != null ? parseInt(data.kostenIntrekking) : null;
  if (data.kostenBedenktijd !== undefined) updateData.kostenBedenktijd = data.kostenBedenktijd !== "" && data.kostenBedenktijd != null ? parseInt(data.kostenBedenktijd) : null;
  if (data.aankoopTariefVast !== undefined) updateData.aankoopTariefVast = data.aankoopTariefVast !== "" && data.aankoopTariefVast != null ? parseInt(data.aankoopTariefVast) : null;
  if (data.aankoopToeslagExtraWoning !== undefined) updateData.aankoopToeslagExtraWoning = data.aankoopToeslagExtraWoning !== "" && data.aankoopToeslagExtraWoning != null ? parseInt(data.aankoopToeslagExtraWoning) : null;
  if (data.aankoopMaxWoningen !== undefined) updateData.aankoopMaxWoningen = data.aankoopMaxWoningen !== "" && data.aankoopMaxWoningen != null ? parseInt(data.aankoopMaxWoningen) : null;
  if (data.aankoopKostenNietDoorzetten !== undefined) updateData.aankoopKostenNietDoorzetten = data.aankoopKostenNietDoorzetten !== "" && data.aankoopKostenNietDoorzetten != null ? parseInt(data.aankoopKostenNietDoorzetten) : null;
  if (data.aankoopWerkgebied !== undefined) updateData.aankoopWerkgebied = nonEmptyString(data.aankoopWerkgebied);
  if (data.hypotheekAdviseurId !== undefined) updateData.hypotheekAdviseurId = data.hypotheekAdviseurId || null;

  let project;
  try {
    const actor = await apiActor(request);
    project = await prisma.$transaction(tx =>
      saveProjectFields(tx, id, updateData, data.updatedAt, actor), { isolationLevel:"Serializable" });
  } catch (error) {
    if (error instanceof DuplicateProject) return NextResponse.json({error:error.message,check:error.check},{status:409});
    if (error instanceof InvalidCode) return NextResponse.json({error:"Controleer de Realworks-code en het type opdracht."},{status:400});
    const message = stageError(error);
    if (message) return NextResponse.json({ error: message }, { status: 409 });
    throw error;
  }

  return NextResponse.json({ success: true, project });
}
