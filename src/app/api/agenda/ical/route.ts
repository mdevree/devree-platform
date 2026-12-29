import { createHmac, timingSafeEqual } from "node:crypto";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { accepts, feedKey, parseFeed, type Snapshot } from "@/lib/ical";
import { inspectCalendar } from "@/lib/icalOffice";

const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET() {
  const user = (await auth())?.user;
  if (!user?.id) return reply({}, 401);
  if (
    !(await prisma.user.findFirst({
      where: {
        id: user.id,
        active: true,
        email: "melvin@devreemakelaardij.nl",
      },
      select: { id: true },
    }))
  )
    return reply(null);
  const state = await prisma.appSetting.findUnique({ where: { key: feedKey } });
  if (!state) return reply(null);
  const feed = state.value as unknown as Snapshot;
  const { result, missing, at, fresh } = await inspectCalendar(prisma, feed);
  return reply({ result, missing, at, fresh });
}

export async function POST(req: Request) {
  const root = process.env.N8N_WEBHOOK_SECRET;
  const sig = req.headers.get("x-agenda-signature") || "";
  if (!root || !/^[a-f0-9]{64}$/.test(sig)) return reply({}, 401);
  const size = Number(req.headers.get("content-length"));
  if (!size || size > 250000) return reply({}, 413);
  const raw = await req.text();
  const key = createHmac("sha256", root)
    .update("devree-ical-v1/756270")
    .digest("hex");
  if (
    !timingSafeEqual(
      createHmac("sha256", key).update(raw).digest(),
      Buffer.from(sig, "hex"),
    )
  )
    return reply({}, 401);
  const body = await Promise.resolve()
    .then(() => JSON.parse(raw))
    .catch(() => null);
  const feed = parseFeed(body, Math.floor(Date.now() / 1000));
  if (!feed || typeof body.apply !== "boolean") return reply({}, 400);
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM app_settings WHERE \`key\`=${feedKey} FOR UPDATE`;
        const prev = await tx.appSetting.findUnique({
          where: { key: feedKey },
        });
        if (!accepts(prev?.value as unknown as Snapshot | null, feed))
          return reply({}, 409);
        const { result, changes, missing } = await inspectCalendar(
          tx,
          feed,
          body.apply,
        );
        const counts: Record<string, number> = {};
        for (const r of result) counts[r.reason] = (counts[r.reason] || 0) + 1;
        const matched =
          result.length -
          (counts["Alleen iCal"] || 0) -
          (counts["Afwijkende afspraak"] || 0);
        if (matched < result.length * 0.75) throw Error("Onvoldoende overlap");
        if (body.apply)
          await tx.appSetting.upsert({
            where: { key: feedKey },
            create: { key: feedKey, value: feed },
            update: { value: feed },
          });
        return reply({
          applied: body.apply,
          total: result.length,
          matched,
          missing: missing.length,
          counts,
          contacts: changes.filter((c) => c.contact).length,
          projects: changes.filter((c) => c.project).length,
          suggestions: result.filter((r) => r.suggestion).length,
        });
      },
      { timeout: 25000 },
    );
  } catch {
    return reply({ error: "Agenda niet bijgewerkt" }, 503);
  }
}
