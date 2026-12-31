import { pbxServiceAuthorized } from "@/lib/pbx/auth";
import { get, put, response, stateNow } from "@/lib/werkdag/store";
import { callStart } from "@/lib/werkdag/live";
import { dayOf, minute } from "@/lib/werkdag/core";
export async function POST(req: Request) {
  const owner = process.env.WEBPHONE_USER_ID;
  if (!pbxServiceAuthorized(req) || !owner) return response(null, 403);
  const v = await req.json().catch(() => null);
  const now = Date.now();
  if (
    !v ||
    !Number.isSafeInteger(v.at) ||
    Math.abs(v.at - now) > 12000 ||
    !Number.isSafeInteger(v.until) ||
    v.until < 0 ||
    typeof v.manual !== "boolean" ||
    typeof v.active !== "string" ||
    !/^[a-zA-Z0-9._-]{0,80}$/.test(v.active)
  )
    return response(null, 400);
  const recent = await get<{ at: number; active: string; since?: number }>(
    owner,
    "pbx",
  );
  if (recent && v.at <= recent.at) return response(null, 409);
  await put(owner, dayOf(now), "pbx", "pbx", {
    at: v.at,
    until: v.until,
    manual: v.manual,
    active: v.active,
    since: callStart(recent, v),
  });
  const { until } = await stateNow(owner, now);
  return response({ at: now, until: Math.min(now + 3 * 60 * minute, until) });
}
