import { prisma } from "../prisma";
import { activeSource, recentResponse } from "./decisions";
import { revise, setTaskState } from "./work";
export async function checkWaiting() {
  const pending = await prisma.officeReview.findMany({
    where: {
      state: { in: ["wachten", "goedgekeurd"] },
      kind: { not: "origin" },
    },
    select: { id: true, version: true },
  });
  let changed = 0,
    errors = 0;
  for (const p of pending) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const row = await tx.officeReview.findUniqueOrThrow({
          where: { id: p.id },
        });
        if (p.version !== row.version) return false;
        const reason = (await activeSource(tx, row))
          ? await recentResponse(tx, row)
          : "Bron of afspraak controleren";
        if (!reason) return false;
        await setTaskState(
          tx,
          row,
          "open",
          "system",
          "Wijziging bij deze relatie controleren",
        );
        await revise(
          tx,
          row,
          "system",
          "opnieuw controleren",
          { state: "controle", evidence: reason },
          reason,
        );
        return true;
      });
      if (result) changed++;
    } catch {
      errors++;
    }
  }
  return { checked: pending.length, changed, errors };
}
let measuring = false;
async function measureSearch() {
  measuring = true;
  try {
    const { evaluateSearch } = await import("./searchEvaluation");
    const results = await evaluateSearch();
    const errors = results.filter((r) => !r).length;
    if (errors) console.error("Zoekadviezen meten", { errors });
  } catch {
    console.error("Meting zoekadviezen niet voltooid");
  } finally {
    measuring = false;
  }
}
let running = false;
export function startOfficeCheck() {
  const check = async () => {
    if (running) return;
    running = true;
    try {
      if (
        (
          await prisma.appSetting.findUnique({
            where: { key: "office_review_enabled" },
          })
        )?.value !== false
      ) {
        const result = await checkWaiting();
        const key = "last_office_review",
          value = { ...result, at: new Date().toISOString() };
        await prisma.appSetting.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
        if (result.errors) console.error("Opvolging controleren", result);
        const {scanSearch} = await import("./searchReview");
        const search = await scanSearch();
        if (search?.errors) console.error("Zoekadviezen controleren", search);
        if (!measuring) void measureSearch();
      }
    } catch {
      console.error("Controle van werkafspraken niet voltooid");
    } finally {
      running = false;
    }
  };
  setTimeout(check, 45000).unref();
  setInterval(check, 900000).unref();
}
