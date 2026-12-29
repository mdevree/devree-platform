import { syncedEdit } from "@/lib/office/viewingCase";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logChange } from "@/lib/office/audit";
import { visiblePurposes } from "@/lib/office/draft";
import {
  sameWhatsAppMobileOrigin,
  whatsappMobileActor,
} from "@/lib/whatsappMobileAccess";

type Params = { params: Promise<{ id: string }> };
async function change(req: NextRequest, params: Params, remove: boolean) {
  const actor = await whatsappMobileActor();
  if (!actor || !sameWhatsAppMobileOrigin(req))
    return NextResponse.json({ error: "Log opnieuw in." }, { status: 403 });
  const { id } = await params.params;
  const data = await req.json().catch(() => null);
  const status = remove ? "rejected" : (data?.status ?? "draft");
  if (
    !data ||
    typeof data.version !== "string" ||
    !["draft", "approved", "rejected"].includes(status) ||
    (!remove &&
      (typeof data.body !== "string" ||
        !data.body.trim() ||
        data.body.length > 10000)) ||
    Object.keys(data).some(
      (k) => !["status", "body", "version", "reviewedBy"].includes(k),
    )
  ) {
    return NextResponse.json(
      { error: "Controleer de tekst en versie van dit concept." },
      { status: 400 },
    );
  }
  const result = await prisma
    .$transaction(async (tx) => {
      const original = await tx.followUpDraft.findFirst({
        where: {
          id,
          ...visiblePurposes(actor.email),
          sentAt: null,
          status: { in: ["draft", "approved", "failed"] },
        },
        include: { housingDelivery: true },
      });
      if (
        !original ||
        original.updatedAt.toISOString() !== data.version ||
        (original.housingDelivery && original.housingDelivery.state !== "ready")
      )
        return null;
      const changed = await tx.followUpDraft.updateMany({
        where: {
          id,
          updatedAt: original.updatedAt,
          status: original.status,
          sentAt: null,
        },
        data: {
          status,
          body: remove ? original.body : data.body,
          reviewedBy: status === "draft" ? null : actor.email,
          reviewedAt: status === "draft" ? null : new Date(),
          updatedAt: new Date(Math.max(Date.now(), +original.updatedAt + 1)),
        },
      });
      if (!changed.count) return null;
      if (original.housingDelivery && status === "rejected") {
        const cancelled = await tx.housingAlertDelivery.updateMany({
          where: { draftId: id, state: "ready" },
          data: { state: "rejected" },
        });
        if (!cancelled.count) throw Error("conflict");
      }
      const next = await tx.followUpDraft.findUniqueOrThrow({ where: { id } });
      await syncedEdit(tx,original,next,actor.email);
      await logChange(
        tx,
        "concept",
        id,
        actor.id,
        status,
        original,
        next,
        original.agendaAfspraakId,
      );
      return next;
    })
    .catch((e) => {
      if (e.message === "conflict") return null;
      throw e;
    });
  return result
    ? NextResponse.json(remove ? { ok: true } : result)
    : NextResponse.json(
        { error: "Concept gewijzigd of niet beschikbaar. Vernieuw de pagina." },
        { status: 409 },
      );
}
export function DELETE(req: NextRequest, params: Params) {
  return change(req, params, true);
}
export function PATCH(req: NextRequest, params: Params) {
  return change(req, params, false);
}
