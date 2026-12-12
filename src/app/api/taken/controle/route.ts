import { prisma } from "@/lib/prisma";
import { runReview, reviewSetting, persistFinding } from "@/lib/taskReview";
import { externalProof } from "@/lib/taskRules";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const key = process.env.N8N_WEBHOOK_SECRET;
  const header = req.headers.get("x-webhook-secret") || "";
  if (
    !key ||
    Buffer.byteLength(header) !== Buffer.byteLength(key) ||
    !timingSafeEqual(Buffer.from(key), Buffer.from(header))
  )
    return new Response(null, { status: 401 });
  const body = await req.json();
  if (body.action === "preview") return Response.json(await runReview(false));
  if (body.action === "disable") {
    await prisma.appSetting.upsert({
      where: { key: reviewSetting },
      create: { key: reviewSetting, value: false },
      update: { value: false },
    });
    return Response.json({ enabled: false });
  }
  if (body.action === "enable") {
    const review = await runReview(true);
    await prisma.appSetting.upsert({
      where: { key: reviewSetting },
      create: { key: reviewSetting, value: true },
      update: { value: true },
    });
    return Response.json(review);
  }
  if (
    (await prisma.appSetting.findUnique({ where: { key: reviewSetting } }))
      ?.value !== true
  )
    return new Response(null, { status: 409 });
  if (body.action === "review")
    return Response.json(await runReview(true, body.taskId));
  if (
    body.action === "event" &&
    typeof body.taskId === "string" &&
    body.event
  ) {
    const t = await prisma.task.findUnique({ where: { id: body.taskId } });
    const f = t && externalProof(t, body.event);
    if (!t || !f) return new Response(null, { status: 422 });
    return Response.json({ applied: await persistFinding(t, f, new Date()) });
  }
  return new Response(null, { status: 400 });
}
