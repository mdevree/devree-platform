import type { ActionOpportunity } from "@prisma/client";
import { activeOpportunityIds } from "./activeOpportunities";
import { chanceActions } from "./office/chance";
export async function allowedChance(
  o: ActionOpportunity,
  cmd: "pickup" | "dismiss" | "draft",
) {
  const current =
    o.status === "open" && (await activeOpportunityIds()).includes(o.id);
  return chanceActions(o, current)[cmd];
}
export const staleChance = () =>
  Response.json(
    {
      error: "De actie is al opgepakt of niet meer actueel. Vernieuw de lijst.",
    },
    { status: 409 },
  );
