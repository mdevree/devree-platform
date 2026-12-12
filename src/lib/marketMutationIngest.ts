import type { Prisma, PrismaClient } from "@prisma/client";
import type { ParsedRealworksMutation } from "./realworksMutations";
import { inMarketTransaction, parseMutationDate } from "./marketMutationOrder";
import { upsertMarketObjectFromRealworksMutation } from "./marketObjects";
import { queueListingMatches } from "./listingSearchQueue";

export async function ingestMutation(
  db: PrismaClient,
  mutation: ParsedRealworksMutation,
  context: { sourceMessageId: string; sourceSubject: string | null; sourceDate: Date | null; receivedAt: Date }
) {
  return inMarketTransaction(db, async (tx) => {
    const existing = await tx.realworksObjectMutation.findUnique({
      where: {
        sourceMessageId_exchangeObjectId_mutationType: {
          sourceMessageId: context.sourceMessageId,
          exchangeObjectId: mutation.exchangeObjectId,
          mutationType: mutation.mutationType,
        },
      },
      select: { id: true },
    });
    if (existing) return "replay";

    const decision = await upsertMarketObjectFromRealworksMutation(tx, mutation, context);
    // Do not restore previously purged mail content.
    if (decision === "retained_closure") return decision;
    const row = await tx.realworksObjectMutation.create({
      data: {
        ...context,
        ...mutation,
        mutationDate: parseMutationDate(mutation.mutationDate),
        features: mutation.features as Prisma.InputJsonObject,
      },
    });
    if (decision === "apply" && mutation.mutationType === "new") await queueListingMatches(tx, row);
    return decision;
  });
}
