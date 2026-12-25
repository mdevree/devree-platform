import { auth } from "@/lib/auth";
import { speechAccess } from "@/lib/pbx/spraakView";
import { loadProgress } from "@/lib/profile/loadProgress";
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: Request) {
  const id = (await auth())?.user?.id;
  if (!id || !(await speechAccess(id, true)).shared) return reply(null, 403);
  const value = new URL(req.url).searchParams.get("contact") || "";
  if (!/^[1-9][0-9]{0,9}$/.test(value)) return reply(null, 400);
  try {
    return reply(await loadProgress(Number(value)));
  } catch {
    return reply(null, 503);
  }
}
