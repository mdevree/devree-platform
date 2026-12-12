import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string; proposalId: string }> },
) {
  const session = await auth();
  if (!session?.user?.id)
    return Response.json({ error: "Niet ingelogd" }, { status: 401 });
  const { id, proposalId } = await params;
  const result = await prisma.projectProposal.updateMany({
    where: {
      id: proposalId,
      projectId: id,
      status: "OPEN",
      acceptedAt: null,
      documensoDocumentId: null,
      documensoEnvelopeId: null,
      documensoSigningUrl: null,
    },
    data: {
      status: "REVOKED",
      revokedBy: session.user.id,
      revokedAt: new Date(),
    },
  });
  return result.count
    ? Response.json({ success: true })
    : Response.json(
        {
          error:
            "Dit voorstel is gewijzigd of al in behandeling. Ververs het dossier.",
        },
        { status: 409 },
      );
}
