import type { Db } from "./audit";
// A negative response on a single listing is not a request to stop contact in other cases.
export const generalPause = (text: string) =>
  /\b(?:geen (?:verder )?contact|niet (?:meer )?(?:bellen|appen|benaderen|mailen)|met rust)\b/i.test(
    text,
  ) && !/\b(?:woning|dit huis|dit pand|hierover)\b/i.test(text);
export async function heldAppointments(
  tx: Db,
  items: { agendaAfspraakId: string | null; mauticContactId: number | null }[],
) {
  const held = new Set<string>();
  const appointments = items.flatMap((d) =>
    d.agendaAfspraakId ? [d.agendaAfspraakId] : [],
  );
  if (!appointments.length) return held;
  const rows = await tx.officeReview.findMany({
    where: {
      kind: { in: ["promise", "wait", "pause", "check"] },
      OR: [
        { appointmentId: { in: appointments } },
        {
          contactId: {
            in: items.flatMap((d) =>
              d.mauticContactId ? [d.mauticContactId] : [],
            ),
          },
          state: "rust",
        },
      ],
    },
    select: {
      appointmentId: true,
      contactId: true,
      state: true,
      title: true,
      kind: true,
    },
  });
  for (const r of rows) {
    if (r.kind === "pause" && r.state !== "rust") continue;
    if (r.appointmentId && appointments.includes(r.appointmentId))
      held.add(r.appointmentId);
    if (r.state === "rust" && r.contactId && generalPause(r.title))
      for (const item of items)
        if (r.contactId === item.mauticContactId && item.agendaAfspraakId)
          held.add(item.agendaAfspraakId);
  }
  return held;
}
