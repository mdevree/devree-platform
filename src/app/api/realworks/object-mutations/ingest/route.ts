import { NextRequest, NextResponse } from "next/server";
import { isAuthorized } from "@/lib/apiAuth";
import { prisma } from "@/lib/prisma";
import { reconcileEnergyLabels } from "@/lib/energyLabels";
import { parseRealworksMutationEmailHtml } from "@/lib/realworksMutations";
import { recalculateActionOpportunities } from "@/lib/actionOpportunities";
import { ingestMutation } from "@/lib/marketMutationIngest";
import { inMarketTransaction } from "@/lib/marketMutationOrder";

export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }

  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ error: "Ongeldige JSON payload" }, { status: 400 });
  }

  const record = payload as Record<string, unknown>;
  const html =
    String(record.htmlBody || record.textHtml || record.html || record.bodyHtml || "");
  if (!html.trim()) {
    return NextResponse.json({ error: "htmlBody is verplicht" }, { status: 400 });
  }

  const sourceMessageId =
    String(record.messageId || record.emailId || record.id || "").trim() ||
    `realworks-mutatie-${String(record.subject || "")}-${String(record.date || "")}`;
  const sourceSubject = String(record.subject || "").trim() || null;
  const parsedSourceDate = record.date ? new Date(String(record.date)) : null;
  const sourceDate =
    parsedSourceDate && !Number.isNaN(parsedSourceDate.getTime())
      ? parsedSourceDate
      : null;

  const mutations = parseRealworksMutationEmailHtml(html);
  let created = 0;
  const updated = 0; // Immutable message keys. Count replays separately.
  const decisions: Record<string, number> = {};
  const receivedAt = new Date();

  for (const mutation of mutations) {
    const decision = await ingestMutation(prisma, mutation, {
      sourceMessageId, sourceSubject, sourceDate, receivedAt,
    });
    decisions[decision] = (decisions[decision] || 0) + 1;
    if (decision !== "replay" && decision !== "retained_closure") created++;
  }

  const opportunities = decisions.apply
    ? await recalculateActionOpportunities()
    : { created: 0, updated: 0, skipped: 0 };

  await inMarketTransaction(prisma, (tx) => tx.realworksMutationIngestRun.upsert({
    where: { sourceMessageId },
    update: {
      sourceSubject,
      sourceDate,
      processedAt: receivedAt,
      status: "success",
      parsed: mutations.length,
      created,
      updated,
      opportunitiesCreated: opportunities.created,
      opportunitiesUpdated: opportunities.updated,
      opportunitiesSkipped: opportunities.skipped,
      error: null,
    },
    create: {
      sourceMessageId,
      sourceSubject,
      sourceDate,
      processedAt: receivedAt,
      status: "success",
      parsed: mutations.length,
      created,
      updated,
      opportunitiesCreated: opportunities.created,
      opportunitiesUpdated: opportunities.updated,
      opportunitiesSkipped: opportunities.skipped,
    },
  }));

  if (created) await reconcileEnergyLabels().catch(() => console.error("Energielabelkoppeling wordt bij volgende import herhaald"));

  return NextResponse.json({
    success: true,
    parsed: mutations.length,
    created,
    updated,
    decisions,
    opportunities,
  });
}
