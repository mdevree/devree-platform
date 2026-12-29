import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { inspectProjects, InvalidCode } from "@/lib/projectDuplicates";

export async function POST(request: Request) {
  if (!(await auth())?.user?.id) return Response.json({}, { status: 401 });
  const d = await request.json().catch(() => null);
  if (!d || typeof d !== "object" || Array.isArray(d))
    return Response.json({}, { status: 400 });
  try {
    return Response.json(await inspectProjects(prisma, d), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof InvalidCode) return Response.json({}, { status: 400 });
    throw e;
  }
}
