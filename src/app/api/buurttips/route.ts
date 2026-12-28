import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { invoer } from "@/lib/buurttips";
import type { NextRequest } from "next/server";

const headers = { "Cache-Control": "private, no-store" };
const fout = (status: number) =>
  Response.json({ ok: false }, { status, headers });

export async function GET(req: NextRequest) {
  // The extension receives city totals only. Never provide notes or coordinates by key.
  if (req.nextUrl.searchParams.get("aantallen") === "1") {
    const key = process.env.N8N_WEBHOOK_SECRET;
    if (!key || key !== req.headers.get("x-webhook-secret")) return fout(401);
    const rows = await prisma.buurtTip.groupBy({
      by: ["plaats"],
      _count: { _all: true },
    });
    return Response.json(
      Object.fromEntries(rows.map((r) => [r.plaats, r._count._all])),
      { headers },
    );
  }
  if (!(await auth())?.user?.id) return fout(401);
  const [tips, keuzes, scan, verhalen] = await Promise.all([
    prisma.buurtTip.findMany({
      orderBy: [{ plaats: "asc" }, { titel: "asc" }, { id: "asc" }],
    }),
    prisma.buurtRedactie.findMany(),
    prisma.buurtScan.findUnique({ where: { naam: "move" } }),
    prisma.buurtVerhaal.findMany({ omit: { revisie: true } }),
  ]);
  const beoordelingen = new Map(
    verhalen.map(({ id, ...verhaal }) => [id, verhaal]),
  );
  const redactie = new Map(keuzes.map((k) => [k.id, k]));
  return Response.json(
    {
      tips: tips.map((t) => {
        const k = redactie.get(t.id);
        return {
          ...t,
          verhaal: beoordelingen.get(t.id) ?? null,
          fase: k?.fase ?? "Nieuw",
          notitie: k?.notitie ?? "",
        };
      }),
      stand: scan ? JSON.parse(scan.stand) : null,
      bijgewerkt: scan?.bijgewerkt ?? null,
    },
    { headers },
  );
}

export async function PATCH(req: NextRequest) {
  if (!(await auth())?.user?.id) return fout(401);
  if (
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return fout(403);
  const data = invoer(await req.json().catch(() => null));
  if (!data) return fout(400);
  const { id, fase, notitie } = data;
  if (
    !(await prisma.buurtTip.findUnique({ where: { id }, select: { id: true } }))
  )
    return fout(404);
  await prisma.buurtRedactie.upsert({
    where: { id },
    create: data,
    update: { fase, notitie },
  });
  return Response.json(data, { headers });
}
