import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

// Exim BCC filter and Mautic pixel path both active at this instant.
// Old copies can still be opened later. Never move them into the measured set.
export const mailStart = Date.parse("2026-12-29T21:50:33Z");
type Receipt = {
  id: string;
  contactId: number | null;
  updatedAt: Date;
  proof: boolean;
};
type Flag = number | bigint | boolean;
type Stats = {
  stat_id: bigint | number;
  contact_id: number | bigint;
  sent_at: Date;
  failed: Flag;
  raw_open: Flag;
  possible_open: Flag;
  raw_click: Flag;
  possible_click: Flag;
};
type Signal = "geen" | "onzeker" | "mogelijk";
export type MailReading =
  | { status: "ouder" | "onbekend" | "fout" }
  | { status: "gemeten"; opening: Signal; click: Signal };
function signal(raw: Flag, possible: Flag): Signal {
  return !Number(raw) ? "geen" : Number(possible) ? "mogelijk" : "onzeker";
}

export function linkMail(receipts: Receipt[], stats: Stats[] | null) {
  const results = new Map<string, MailReading>();
  const candidates = receipts.map(
    (r) =>
      stats?.filter(
        (s) =>
          Number(s.contact_id) === r.contactId &&
          Math.abs(+s.sent_at - +r.updatedAt) <= 120000,
      ) ?? [],
  );
  const uses = new Map<string, number>();
  for (const list of candidates)
    for (const s of list)
      uses.set(String(s.stat_id), (uses.get(String(s.stat_id)) ?? 0) + 1);
  receipts.forEach((r, i) => {
    const list = candidates[i],
      s = list[0];
    let value: MailReading = { status: "onbekend" };
    if (r.proof && list.length === 1 && uses.get(String(s.stat_id)) === 1) {
      if (Number(s.failed)) value = { status: "fout" };
      else if (+r.updatedAt < mailStart || +s.sent_at < mailStart)
        value = { status: "ouder" };
      else
        value = {
          status: "gemeten",
          opening: signal(s.raw_open, s.possible_open),
          click: signal(s.raw_click, s.possible_click),
        };
    }
    results.set(r.id, value);
  });
  return results;
}

// One read when the owner opens the report. Never feeds timers, scoring or delivery.
export async function searchMailReadings(receipts: Receipt[]) {
  const contacts = [
    ...new Set(receipts.flatMap((r) => (r.contactId ? [r.contactId] : []))),
  ];
  if (!contacts.length) return linkMail(receipts, []);
  try {
    const stats = await prisma.$queryRaw<
      Stats[]
    >`SELECT stat_id,contact_id,sent_at,failed,raw_open,possible_open,raw_click,possible_click FROM dv_search_mail_metrics WHERE contact_id IN (${Prisma.join(contacts)})`;
    return linkMail(receipts, stats);
  } catch {
    console.error("Mautic-mailmeting niet beschikbaar");
    return linkMail(receipts, null);
  }
}

export function mailTotals(rows: { mail?: MailReading }[]) {
  const mail = rows.flatMap((r) => (r.mail ? [r.mail] : []));
  const measured = mail.flatMap((m) => (m.status === "gemeten" ? [m] : []));
  function group(key: "opening" | "click") {
    return {
      possible: measured.filter((m) => m[key] === "mogelijk").length,
      excluded: measured.filter((m) => m[key] === "onzeker").length,
    };
  }
  return {
    total: mail.length,
    measured: measured.length,
    older: mail.filter((m) => m.status === "ouder").length,
    unknown: mail.filter((m) => m.status === "onbekend").length,
    failed: mail.filter((m) => m.status === "fout").length,
    opening: group("opening"),
    click: group("click"),
  };
}
