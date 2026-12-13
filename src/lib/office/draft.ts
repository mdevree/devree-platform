import type { FollowUpDraft, Prisma, ProjectStatus } from "@prisma/client";
import { reviewEmail } from "../listingSearch";

// Een reactie op een ouder voorstel blijft bewaard. Zij mag een lopende
// verkoop of een afgesloten verkoopdossier niet terugzetten in de offertefase.
export const protectedSaleStages: ProjectStatus[] = [
  "ONDER_BOD", "KOOPAKTE", "VERKOCHT_OV", "VERKOCHT", "GEPASSEERD", "AFGEROND",
];
export function protectedSale(type: string, stage: ProjectStatus | null) {
  return type === "VERKOOP" && stage !== null && protectedSaleStages.includes(stage);
}
// Gebruik dit in de schrijfactie zelf, ook als het dossier al eerder is gelezen.
export const outsideProtectedSale = {
  OR: [
    { type: { not: "VERKOOP" } },
    { projectStatus: null },
    { projectStatus: { notIn: protectedSaleStages } },
  ],
} satisfies Prisma.ProjectWhereInput;

export const privatePurpose = "bezichtiging_followup_persoonlijk";
export function visiblePurposes(
  email?: string | null,
): Prisma.FollowUpDraftWhereInput {
  return email?.toLowerCase() === reviewEmail
    ? {}
    : { purpose: { notIn: ["zoekmelding", privatePurpose] } };
}
export function isViewing(purpose: string) {
  return ["bezichtiging_followup", privatePurpose].includes(purpose);
}
export function mayRelease(
  d: Pick<FollowUpDraft, "status" | "sentAt" | "updatedAt" | "reviewedBy">,
  actor: string | null | undefined,
  version?: Date,
) {
  return (
    !!actor &&
    !!d.reviewedBy &&
    d.status === "approved" &&
    !d.sentAt &&
    !!version &&
    d.updatedAt.getTime() === version.getTime()
  );
}
export function proposalNeedsAttention(
  status: string,
  stage: string | null,
  expires: Date | null,
  now: Date,
) {
  if (stage === "GEANNULEERD" || stage === "VERKOCHT" || stage === "VERKOCHT_OV") return false;
  if (status === "ACCEPTED")
    return ![
      "OTD_ONDERTEKEND",
      "ACTIEF",
      "LIVE_FUNDA",
      "ONDER_BOD",
      "KOOPAKTE",
      "GEPASSEERD",
      "AFGEROND",
    ].includes(stage ?? "");
  return status === "ERROR" && (!expires || expires > now);
}
