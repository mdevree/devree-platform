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
export async function GET() {
  return (await owner()) ? json(await list()) : denied();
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
