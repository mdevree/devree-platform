import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deskAllowed, webPhoneAllowed } from "@/lib/pbx/phone";
import { callEmitter } from "@/lib/callStream";

export async function GET(req: Request) {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return new Response(null, { status: 401 });
  const allowed = async () =>
    !!(
      await prisma.user.findUnique({ where: { id }, select: { active: true } })
    )?.active;
  if (!(await allowed())) return new Response(null, { status: 403 });
  const preview =
    webPhoneAllowed(id, process.env.WEBPHONE_USER_ID) ||
    deskAllowed(id, process.env.WEBPHONE_DESK_USER_IDS);
  const encoder = new TextEncoder();
  let stop: () => void = () => {};
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (line: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(line + "\n\n"));
        } catch {
          stop();
        }
      };
      const unsubscribe = callEmitter.subscribe((event) => {
        if (
          (event.type === "call-preview" || event.type === "call-withdraw") &&
          !preview
        )
          return;
        send("data: " + JSON.stringify(event));
      });
      const heartbeat = setInterval(async () => {
        if (
          Date.now() >= Date.parse(session.expires) ||
          !(await allowed().catch(() => false))
        )
          return stop();
        send(": heartbeat");
      }, 30000);
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        req.signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          /* stream already cancelled */
        }
      };
      if (req.signal.aborted) return stop();
      req.signal.addEventListener("abort", stop, { once: true });
      send('data: {"type":"connected"}');
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
