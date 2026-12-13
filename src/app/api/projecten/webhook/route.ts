import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { protectedSale } from "@/lib/office/draft";
import { managedSaleStage } from "@/lib/saleStages";

/**
 * POST /api/projecten/webhook
 * Ontvang project data van n8n
 * - Met notionPageId: upsert op basis van notionPageId
 * - Zonder notionPageId: maak nieuw project aan (bijv. vanuit NWWI taxatie flow)
 */
export async function POST(request: NextRequest) {
  try {
    // Webhook secret verificatie
    const webhookSecret = request.headers.get("x-webhook-secret");
    if (
      process.env.N8N_WEBHOOK_SECRET &&
      webhookSecret !== process.env.N8N_WEBHOOK_SECRET
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const payload = await request.json();
    const data = payload.body || payload;

    if (data.projectStatus != null && typeof data.projectStatus !== "string") {
      return NextResponse.json({ error: "Ongeldige projectstatus." }, { status: 400 });
    }
    if (managedSaleStage(data.projectStatus)) {
      return NextResponse.json({ error: "Beheer de verkoopfase in het dossier." }, { status: 409 });
    }
    if (data.projectStatus === "MONDELING_AKKOORD") {
      return NextResponse.json({ error: "Leg mondeling akkoord vast in het dossier." }, { status: 409 });
    }
    if (!data.name && !data.notionPageId) {
      return NextResponse.json(
        { error: "name of notionPageId is verplicht" },
        { status: 400 }
      );
    }

    const existing = data.notionPageId ? await prisma.project.findUnique({
      where: { notionPageId: data.notionPageId }, select: { id: true, type: true, projectStatus: true },
    }) : null;
    if (existing) {
      if (existing.projectStatus === "MONDELING_AKKOORD") {
        return NextResponse.json({ success: true, project: existing, skipped: "Wacht op klant" });
      }
      if (existing.projectStatus === "GEANNULEERD") {
        return NextResponse.json({ success: true, project: existing, skipped: "Project geannuleerd" });
      }
      if (protectedSale(existing.type, existing.projectStatus)) {
        return NextResponse.json({ success: true, project: existing, skipped: "Verkoopfase behouden" });
      }
    }

    const mauticContactId = data.mauticContactId ? parseInt(data.mauticContactId) : null;

    // Hypotheekadviseur koppelen via ID, bedrijfsnaam of naam
    // Zoekt eerst op bedrijfsnaam, dan op naam. Maakt automatisch aan als niet gevonden.
    let hypotheekAdviseurId: string | null = null;
    if (data.hypotheekAdviseurId) {
      hypotheekAdviseurId = data.hypotheekAdviseurId;
    } else if (data.hypotheekAdviseurBedrijf || data.hypotheekAdviseurNaam) {
      // Zoek op bedrijfsnaam (meest uniek)
      let adviseur = null;
      if (data.hypotheekAdviseurBedrijf) {
        adviseur = await prisma.hypotheekAdviseur.findFirst({
          where: { bedrijf: data.hypotheekAdviseurBedrijf, actief: true },
        });
      }
      // Fallback: zoek op naam
      if (!adviseur && data.hypotheekAdviseurNaam) {
        adviseur = await prisma.hypotheekAdviseur.findFirst({
          where: { naam: data.hypotheekAdviseurNaam, actief: true },
        });
      }

      if (adviseur) {
        hypotheekAdviseurId = adviseur.id;
      } else {
        // Automatisch aanmaken als niet gevonden
        const nieuw = await prisma.hypotheekAdviseur.create({
          data: {
            naam: data.hypotheekAdviseurNaam || data.hypotheekAdviseurBedrijf,
            bedrijf: data.hypotheekAdviseurBedrijf || null,
            email: data.hypotheekAdviseurEmail || null,
            telefoon: data.hypotheekAdviseurTelefoon || null,
            actief: true,
          },
        });
        hypotheekAdviseurId = nieuw.id;
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const projectData: any = {
      name: data.name || "Naamloos project",
      description: data.description || null,
      type: data.type || "VERKOOP",
      projectStatus: data.projectStatus || "LEAD",
      status: data.status || "lead",
      address: data.address || null,
      contactName: data.contactName || null,
      contactPhone: data.contactPhone || null,
      contactEmail: data.contactEmail || null,
      mauticContactId,
      // Woning velden
      woningAdres: data.woningAdres || null,
      woningPostcode: data.woningPostcode || null,
      woningPlaats: data.woningPlaats || null,
    };

    if (hypotheekAdviseurId) {
      projectData.hypotheekAdviseurId = hypotheekAdviseurId;
    }

    let project;

    if (existing) {
      // Alleen dezelfde, ongewijzigde fase mag door dit bericht worden bijgewerkt.
      project = await prisma.project.update({
        where: {
          id: existing.id, notionPageId: data.notionPageId, cancelledAt: null,
          type: existing.type, projectStatus: existing.projectStatus,
        },
        data: projectData,
      });
    } else {
      // Nieuw project aanmaken (bijv. vanuit n8n NWWI taxatie flow)
      project = await prisma.project.create({
        data: { ...projectData, notionPageId: data.notionPageId || null },
      });
    }

    // Als er een mauticContactId meegegeven is, ook upserten in project_contacts
    if (mauticContactId) {
      await prisma.projectContact.upsert({
        where: {
          projectId_mauticContactId: {
            projectId: project.id,
            mauticContactId,
          },
        },
        update: {},
        create: {
          projectId: project.id,
          mauticContactId,
          role: "opdrachtgever",
        },
      });
    }

    return NextResponse.json({
      success: true,
      project: {
        id: project.id,
        name: project.name,
        type: project.type,
        projectStatus: project.projectStatus,
        status: project.status,
        hypotheekAdviseurId: project.hypotheekAdviseurId,
      },
      action: project.createdAt.getTime() === project.updatedAt.getTime() ? "created" : "updated",
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "P2025" || error.code === "P2002")) {
      return NextResponse.json({ error: "Dossier is intussen gewijzigd. Controleer de huidige fase." }, { status: 409 });
    }
    console.error("Projecten webhook fout:", error);
    return NextResponse.json(
      { error: "Interne serverfout" },
      { status: 500 }
    );
  }
}
