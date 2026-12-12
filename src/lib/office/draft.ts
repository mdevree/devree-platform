import type { FollowUpDraft, Prisma } from "@prisma/client";
import { reviewEmail } from "../listingSearch";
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
  if (stage === "GEANNULEERD") return false;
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
