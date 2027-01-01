import { recordBuyer } from "@/lib/office/buyerObservation";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logChange } from "@/lib/office/audit";
import { assessSaleIntake, intakeReadOnly, transportBlocked } from "@/lib/saleIntake";
import { isAuthorized } from "@/lib/apiAuth";
import { searchContactByRealworksCode } from "@/lib/mautic";
import {
  isOtdTriggerFromRealworks,
  normalizeRealworksBrokerObjectForOtd,
  otdCompletenessIssues,
  projectUpdateDataFromOtd,
  realworksPropertyImport,
  stringValue,
} from "@/lib/otd";

export async function POST(request: NextRequest) {
  if (!await isAuthorized(request)) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const body = await request.json();
  const fields = (body?.data && typeof body.data === "object" ? body.data : body) as Record<string, unknown>;

  const otd = normalizeRealworksBrokerObjectForOtd(fields);
  const otdReadyTrigger = isOtdTriggerFromRealworks(fields);
  const updateData = projectUpdateDataFromOtd(otd);
  const realworksSystemId = stringValue(otd.realworksSystemId);
  const realworksProjectSystemId = stringValue(otd.realworksProjectSystemId);
  const objectCode = stringValue(otd.realworksObjectCode);
  const address = stringValue(updateData.woningAdres);

  if (!realworksSystemId && !objectCode && !address) {
    return NextResponse.json(
      { error: "Geen betrouwbare object-sleutel gevonden" },
      { status: 400 },
    );
  }

  const disposition = realworksPropertyImport(otd, fields.lissttrans);
  const objectKeys: Prisma.ProjectWhereInput[] = [
    ...(realworksSystemId ? [{ realworksSystemId }, { realworksId: realworksSystemId }] : []),
    ...(objectCode ? [{ realworksId: objectCode }] : []),
  ];
  const cleanedUpdateData = Object.fromEntries(
    Object.entries(updateData).filter(([, value]) => value !== null && value !== undefined && value !== ""),
  );

  async function saveProject(tx: Prisma.TransactionClient) {
    // Eén adres kan meerdere verkoopopdrachten hebben. Rond alleen het
    // dossier met dezelfde Realworks-objectidentiteit af.
    const identifiers = [
      ...objectKeys,
      ...(realworksProjectSystemId ? [{ realworksProjectSystemId }] : []),
    ];
    let candidates = identifiers.length ? await tx.project.findMany({
      where: { type: "VERKOOP", OR: identifiers }, take: 2,
    }) : [];
    if (!candidates.length && disposition === "regular" && address) {
      candidates = await tx.project.findMany({
        where: {
          type: "VERKOOP",
          woningAdres: address,
          // Een volgende opdracht op hetzelfde adres krijgt een eigen dossier.
          OR: [{ projectStatus: null }, { projectStatus: { notIn: ["AFGEROND", "GEANNULEERD"] } }],
        },
        take: 2,
      });
    }
    // Separate evidence for follow-up. Preserve project phase, client roles and fees.
    const extension = body?.source === "realworks_browserext" &&
      body.realworksPath === "/servlets/objects/broker.brokerobject/save" &&
      fields.source === "realworks" && !!process.env.N8N_WEBHOOK_SECRET && request.headers.get("x-webhook-secret")===process.env.N8N_WEBHOOK_SECRET;
    const decision = assessSaleIntake(candidates, otd, fields, disposition);
    if (decision.ignoredReason) {
      if (extension && candidates.length === 1 && intakeReadOnly(candidates[0]))
        await recordBuyer(tx, fields, candidates[0]);
      return { ignoredReason: decision.ignoredReason };
    }
    const existing = candidates[0];
    if (existing) {
      const completed = decision.completed && !await transportBlocked(tx, existing.id, fields.lissttrans, new Date());
      const statusFields = completed ? { projectStatus: "AFGEROND" as const, status: "afgerond" } : {};
      const project = await tx.project.update({
        where: { id: existing.id, updatedAt: existing.updatedAt },
        data: {
          ...cleanedUpdateData,
          // Een gedeeltelijke save mag een bekende SE-code nooit vervangen door het systeemnummer.
          ...(existing.realworksId && !objectCode ? { realworksId: undefined } : {}),
          projectStatus: undefined, status: undefined, ...statusFields,
        },
      });
      if (completed) {
        await logChange(tx, "project", existing.id, "system:verkoopstatus", "Verstreken transportdatum",
          existing, project, "realworks:lissttrans:" + stringValue(fields.lissttrans));
      }
      if (extension) await recordBuyer(tx, fields, project);
      return { project, created: false };
    }
    const project = await tx.project.create({ data: updateData });
    if (extension) await recordBuyer(tx, fields, project);
    return { project, created: true };
  }

  // Gelijktijdige saves van hetzelfde Realworks-object mogen niet beide een
  // nieuw dossier maken. Herlees na een deadlock binnen een nieuwe transactie.
  const persist = () => prisma.$transaction(saveProject, { isolationLevel: "Serializable" });
  const result = await persist().catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return persist();
    throw error;
  });
  if (result.ignoredReason !== undefined) {
    return NextResponse.json({
      success: true, created: false, ignored: true, project: null,
      ignoredReason: result.ignoredReason,
    });
  }
  const { project, created } = result;

  let linkedMauticContact = null;
  if (otd.realworksRelationCode && !intakeReadOnly(project)) {
    linkedMauticContact = await searchContactByRealworksCode(otd.realworksRelationCode).catch(() => null);
    if (linkedMauticContact) {
      const contactId = linkedMauticContact.id;
      // De fase kan tijdens het opzoeken van de relatie zijn gewijzigd.
      const linked = await prisma.$transaction(async (tx) => {
        const current = await tx.project.findUnique({
          where: { id: project.id, updatedAt: project.updatedAt },
          select: { projectStatus: true, status: true, cancelledAt: true },
        });
        if (!current || intakeReadOnly(current)) return false;
        await tx.projectContact.upsert({
          where: {
            projectId_mauticContactId: {
              projectId: project.id,
              mauticContactId: contactId,
            },
          },
          update: {
            role: "opdrachtgever",
            label: otd.realworksRelationName ?? null,
          },
          create: {
            projectId: project.id,
            mauticContactId: contactId,
            role: "opdrachtgever",
            label: otd.realworksRelationName ?? null,
            addedBy: "realworks-browserext",
          },
        });
        return true;
      }, { isolationLevel: "Serializable" });
      if (!linked) linkedMauticContact = null;
    }
  }

  return NextResponse.json({
    success: true,
    created,
    otdReadyTrigger,
    project,
    linkedMauticContact,
    otd,
    issues: otdCompletenessIssues(otd),
  }, { status: created ? 201 : 200 });
}
