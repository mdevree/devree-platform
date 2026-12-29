import { measurements } from "@/lib/office/measurement";
import { NextRequest, NextResponse } from "next/server";
import { reviewEmail } from "@/lib/listingSearch";
import {
  sameWhatsAppMobileOrigin,
  whatsappMobileActor,
} from "@/lib/whatsappMobileAccess";
import {
  act,
  claim,
  draft,
  ingest,
  inspect,
  list,
  notify,
  reply,
  versioned,
} from "@/lib/office/move";
import { machine } from "@/lib/office/moveRules";
import { Stale } from "@/lib/office/work";
import { Hold } from "@/lib/profile/serviceContext";

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const denied = () => json({ error: "Alleen voor de beoordelaar." }, 403);
async function owner() {
  return (await whatsappMobileActor())?.email.toLowerCase() === reviewEmail;
}
export async function GET(req: NextRequest) {
  if (!(await owner())) return denied();
  if (req.nextUrl.searchParams.has("zoekadvies")) {
    const { searchList } = await import("@/lib/office/searchReview");
    return json(await searchList());
  }
  if (!req.nextUrl.searchParams.has("overzicht")) return json(await list());
  const { getBezichtigingFollowUpLastRun } = await import(
    "@/lib/bezichtigingFollowUp"
  );
  const q = req.nextUrl.searchParams;
  const tab = q.get("lijst");
  const page = Math.min(
    10000,
    Math.max(1, Math.floor(Number(q.get("pagina")) || 1)),
  );
  const [rows, run, stats] = await Promise.all([
    list(
      q.get("move") || undefined,
      tab === "archief" || tab === "wacht" || tab === "werk" ? tab : undefined,
      page,
    ),
    getBezichtigingFollowUpLastRun(),
    measurements().catch(() => null),
  ]);
  const more = tab === "archief" && rows.length > 100;
  const items = more ? rows.slice(0, 100) : rows;
  if (!run || typeof run !== "object" || Array.isArray(run))
    return json({ items, more, run: null, stats });
  const {
    at,
    enabled,
    created,
    skipped,
    errors,
    skippedCount,
    errorCount,
    reasons,
    modelAssessments,
    reused,
  } = run;
  const labels: Record<string, number> = {};
  if (Array.isArray(skipped))
    for (const r of skipped) {
      if (
        r &&
        typeof r === "object" &&
        !Array.isArray(r) &&
        typeof r.reason === "string"
      )
        labels[r.reason] = (labels[r.reason] || 0) + 1;
    }
  return json({
    items,
    more,
    stats,
    run: {
      at,
      enabled,
      created,
      skipped: skippedCount ?? (Array.isArray(skipped) ? skipped.length : 0),
      errors: errorCount ?? (Array.isArray(errors) ? errors.length : 0),
      reasons: reasons ?? labels,
      modelAssessments,
      reused,
    },
  });
}
export async function POST(req: NextRequest) {
  const header = req.headers.get("authorization");
  const inbox = machine("inbox", header),
    editor = machine("editor", header);
  if (!inbox && !editor && (!sameWhatsAppMobileOrigin(req) || !(await owner())))
    return denied();
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 24000
  )
    return denied();
  try {
    const d = await req.json();
    if (inbox) {
      if (d.action === "inspect") return json({ checks: await inspect() });
      if (d.action === "ingest") return json({ status: await ingest(d) });
      if (d.action === "reply") return json({ status: await reply(d) });
      if (d.action === "notify") return json({ status: await notify() });
      return denied();
    }
    if (editor) {
      if (d.action === "claim") return json({ job: await claim() });
      if (d.action !== "draft") return denied();
      await draft(await versioned(d), d, "Umbrel");
      return json({ status: "bewaard" });
    }
    if (d.action === "zoekadvies") {
      const { decideSearch } = await import("@/lib/office/searchReview");
      return json(await decideSearch(d));
    }
    return json({ status: await act(await versioned(d), d, reviewEmail) });
  } catch (e) {
    if (e instanceof Stale || e instanceof Hold)
      return json(
        {
          error:
            "Versie, tekst of brongegevens ongeldig. Controleer de actuele versie.",
        },
        409,
      );
    console.warn(
      "Move-opvolging niet voltooid",
      e instanceof Error ? e.name : "fout",
    );
    return json(
      {
        error: "Controleer de actuele status in Kantoor voordat je verdergaat.",
      },
      503,
    );
  }
}
