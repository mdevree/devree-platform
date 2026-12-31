import { sendNotification } from "web-push";
import {
  getWebPushSubscription,
  webPushConfig,
} from "@/lib/whatsappWebPushConfig";
import {
  identity,
  isPost,
  response,
  meetings,
  get,
  put,
} from "@/lib/werkdag/store";
import { dayOf, minute, notifyTime } from "@/lib/werkdag/core";
import { randomUUID } from "node:crypto";
const when = (ms: number) =>
  new Date(ms).toLocaleTimeString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    hour: "2-digit",
    minute: "2-digit",
  });
const options = [
  "5",
  "10",
  "15",
  "Komt niet",
  "Kan adres niet vinden",
  "Graag terugbellen",
  "Dringend",
];
async function today() {
  const now = Date.now();
  return (await meetings(dayOf(now))).flatMap((a) =>
    a.agbegin &&
    a.agend &&
    +a.agend > now - 30 * minute &&
    /^(aankoop |2e )?bezichtiging( \(planner\))?$/i.test(a.agtype || "")
      ? [
          {
            id: a.id,
            start: +a.agbegin,
            end: +a.agend,
            address: a.aglocation || "Locatie onbekend",
          },
        ]
      : [],
  );
}
export async function GET() {
  const who = await identity(true);
  if (!who) return response(null, 403);
  if (!who.desk) return response({ key: webPushConfig()?.publicKey || "" });
  return response({ visits: await today() });
}
export async function POST(req: Request) {
  if (!isPost(req)) return response(null, 403);
  const who = await identity(true);
  if (!who) return response(null, 403);
  const v = await req.json().catch(() => null);
  if (!v) return response(null, 400);
  if (!who.desk) {
    const sub = getWebPushSubscription(v.subscription);
    if (!sub || !webPushConfig() || !who.push || !who.expiry)
      return response(null, 400);
    await put(who.owner, "0000-00-00", "push", "push", {
      ...sub,
      session: who.push,
      expiry: Date.parse(who.expiry),
    });
    return response({ ok: true });
  }
  const a = (await today()).find(
    (a) => a.id === v.id && a.start === v.start && a.address === v.address,
  );
  if (!a || !options.includes(v.option))
    return response({ error: "Afspraak is gewijzigd. Open opnieuw." }, 409);
  const delay = Number(v.option);
  const detail = delay
    ? delay + " minuten later · verwacht om " + when(notifyTime(a.start, delay))
    : v.option;
  const message =
    when(a.start) + " · " + a.address + " · " + detail + " · via " + who.desk;
  const id = randomUUID(),
    day = dayOf(Date.now());
  await put(who.owner, day, "alert", "alert:" + id, {
    id,
    message,
    seen: false,
    visit: a.id,
  });
  const device = await get<
    NonNullable<ReturnType<typeof getWebPushSubscription>> & { expiry: number }
  >(who.owner, "push");
  const config = webPushConfig();
  let push = false;
  if (device && config && device.expiry > Date.now()) {
    try {
      const result = await sendNotification(
        {
          endpoint: device.endpoint,
          keys: { auth: device.authKey, p256dh: device.p256dh },
        },
        JSON.stringify({
          body: when(a.start) + " · " + detail + " · via " + who.desk,
        }),
        {
          vapidDetails: config,
          TTL: 300,
          timeout: 6000,
          contentEncoding: "aes128gcm",
        },
      );
      push = result.statusCode >= 200 && result.statusCode < 300;
    } catch {
      /* Message remains accessible in Kantoor. */
    }
  }
  return response({ id, push });
}
