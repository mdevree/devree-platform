import { digest } from "@/lib/pbx/spraak";
import { identity, response, get } from "@/lib/werkdag/store";
import { dayOf, type FocusBlock } from "@/lib/werkdag/core";
export async function GET() {
  const who = await identity();
  if (!who) return response(null, 403);
  const [pbx, focus] = await Promise.all([
    get<{ at: number; active: string; manual: boolean; until: number }>(
      who.owner,
      "pbx",
    ),
    get<FocusBlock>(who.owner, "focus:" + dayOf(Date.now())),
  ]);
  const fresh = pbx && Date.now() - pbx.at < 15000;
  return response({
    account: digest("workday-v1:" + who.owner),
    active: fresh ? pbx.active : "",
    ack: fresh ? pbx.until : -1,
    manual: fresh ? pbx.manual : false,
    focus: focus?.until || 0,
    changedAt: focus?.changedAt || 0,
    acknowledgedAt: fresh ? pbx.at : 0,
  });
}
