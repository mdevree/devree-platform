import { NextRequest, NextResponse } from "next/server";
import { Verkoopstart } from "@prisma/client";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { protectedSale } from "@/lib/office/draft";

const VERKOOPSTART_VALUES = new Set<Verkoopstart>(["DIRECT", "UITGESTELD", "SLAPEND"]);

function cleanString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const { id } = await params;
  const data = await request.json();
  const verkoopstart = (cleanString(data.verkoopstart) || "DIRECT") as Verkoopstart;

  if (!VERKOOPSTART_VALUES.has(verkoopstart)) {
    return NextResponse.json({ error: "Ongeldige verkoopstart" }, { status: 400 });
  }

  const existing = await prisma.project.findUnique({ where: { id }, select: { type: true, projectStatus: true } });
  if (!existing) return NextResponse.json({ error: "Project niet gevonden" }, { status: 404 });
  if (existing.projectStatus === "GEANNULEERD") return NextResponse.json({ error: "Dit project is geannuleerd." }, { status: 409 });
  if (protectedSale(existing.type, existing.projectStatus)) {
    return NextResponse.json({ error: "Controleer de verkoopfase. Het voorstel is niet gewijzigd." }, { status: 409 });
  }
  if (existing?.type === "AANKOOP") {
    return NextResponse.json({ error: "Niet beschikbaar voor aankoopprojecten" }, { status: 400 });
  }

  const project = await prisma.project.update({
    where: { id, type: existing.type, cancelledAt: null, projectStatus: existing.projectStatus },
    data: {
      projectStatus: existing.projectStatus === "MONDELING_AKKOORD" ? undefined : "OFFERTE_VERSTUURD",
      verkoopstart,
      startdatum: verkoopstart === "DIRECT" || !data.startdatum ? null : new Date(data.startdatum),
      startReden: verkoopstart === "DIRECT" ? null : cleanString(data.startReden),
    },
  }).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "P2025") return null;
    throw error;
  });
  if (!project) return NextResponse.json({ error: "Het dossier is gewijzigd. Ververs de pagina." }, { status: 409 });

  return NextResponse.json({
    success: true,
    project,
    proposal: {
      status: project.projectStatus,
      verkoopstart: project.verkoopstart,
      startdatum: project.startdatum,
      startReden: project.startReden,
    },
  });
}
