import { currentDesk, type Desk } from "@/lib/werkdag/desk";
import { digest } from "@/lib/pbx/spraak";
import {
  identity,
  response,
  get,
  currentWorkWindow,
} from "@/lib/werkdag/store";
import { dayOf, type FocusBlock } from "@/lib/werkdag/core";
export async function GET(req: Request) {
  const who = await identity();
  if (!who) return response(null, 403);
  const day = dayOf(Date.now());
  const includeWindow = new URL(req.url).searchParams.get("workblocks") === "1";
  const [pbx, focus, choice, workWindow] = await Promise.all([
    get<{ at: number; active: string; manual: boolean; until: number }>(
      who.owner,
      "pbx",
    ),
    get<FocusBlock>(who.owner, "focus:" + day),
    includeWindow ? get<Desk>(who.owner, "desk:" + day) : undefined,
    includeWindow ? currentWorkWindow(who.owner, day) : undefined,
  ]);
  const fresh = pbx && Date.now() - pbx.at < 15000;
  return response({
    desk: currentDesk(choice, workWindow),
    workWindow,
    account: digest("workday-v1:" + who.owner),
    active: fresh ? pbx.active : "",
    ack: fresh ? pbx.until : -1,
    manual: fresh ? pbx.manual : false,
    focus: focus?.until || 0,
    changedAt: focus?.changedAt || 0,
    acknowledgedAt: fresh ? pbx.at : 0,
  });
}
