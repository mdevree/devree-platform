import { logChange } from "./office/audit";
import { prisma } from "./prisma";
import { toWhatsAppJid } from "./phone";
import { getContact } from "./mautic";

export const liveAlerts = () => process.env.HOUSING_ALERT_MODE === "live";
export function eligiblePilot(phone: string | null) {
  const pilot = process.env.HOUSING_ALERT_TEST_PHONE;
  return !!pilot && !!phone && toWhatsAppJid(pilot) === toWhatsAppJid(phone);
}
// Only a manual action for this exact approved version may acquire the claim.
export async function claimHousingDraft(
  draftId: string,
  phone: string,
  search: boolean,
  expectedUpdatedAt: Date,
  actor: string,
) {
  const match = await prisma.housingAlertDelivery.findUniqueOrThrow({
    where: { draftId },
    include: { rule: true },
  });
  if (!liveAlerts() && !eligiblePilot(phone))
    throw new Error("Meekijkstand is actief");
  const contact = await getContact(match.rule.contactId);
  const currentPhone = contact?.mobile || contact?.phone;
  if (
    !currentPhone ||
    toWhatsAppJid(currentPhone) !== toWhatsAppJid(phone) ||
    toWhatsAppJid(phone) !== toWhatsAppJid(match.rule.phone || "")
  ) {
    await prisma.housingAlertDelivery.updateMany({
      where: { id: match.id, state: "ready" },
      data: { state: "review" },
    });
    throw new Error("Controleer het gewijzigde telefoonnummer");
  }
  await prisma.$transaction(async (tx) => {
    const claim = await tx.housingAlertDelivery.updateMany({
      where: {
        id: match.id,
        state: "ready",
        rule: {
          state: "active",
          ...(search
            ? {
                kind: "listing",
                mode: "draft",
                activeFrom: { lte: match.createdAt },
              }
            : {}),
        },
        draft: {
          status: "approved",
          sentAt: null,
          updatedAt: expectedUpdatedAt,
        },
      },
      data: { state: "sending", attemptedAt: new Date() },
    });
    if (!claim.count)
      throw new Error("Deze woningmelding is al verwerkt of gepauzeerd");
    const next = await tx.followUpDraft.update({
      where: {
        id: draftId,
        status: "approved",
        updatedAt: expectedUpdatedAt,
        sentAt: null,
      },
      data: { status: "sending" },
    });
    await logChange(
      tx,
      "concept",
      draftId,
      actor,
      "verzendverzoek",
      { ...next, status: "approved" },
      next,
      match.id,
    );
  });
}
