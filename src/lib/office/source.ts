export const channels = [
  "Onbekend",
  "Website",
  "Telefoon",
  "E-mail",
  "WhatsApp",
  "Sociale media",
  "Persoonlijk",
  "Doorverwijzing",
  "Anders",
] as const;
export type Origin = { channel: string; reason: string; evidence: string };
export function validOrigin(v: Origin) {
  return (
    !!v &&
    channels.some((c) => c === v.channel) &&
    typeof v.reason === "string" &&
    v.reason.length <= 240 &&
    typeof v.evidence === "string" &&
    v.evidence.length <= 190 &&
    (!!v.evidence.trim() || (v.channel === "Onbekend" && !v.reason.trim()))
  );
}
export const emptyOrigin: Origin = {
  channel: "Onbekend",
  reason: "",
  evidence: "",
};
export function earlierViewing(
  p: { id: string; createdAt: Date; owners: number[] },
  a: {
    id: string;
    projectId: string | null;
    agbegin: Date | null;
    mauticContactId: number | null;
    agtype: string | null;
    agstatus: string | null;
    aginactive: boolean | null;
  },
) {
  return (
    !!a.projectId &&
    a.projectId !== p.id &&
    !!a.mauticContactId &&
    p.owners.includes(a.mauticContactId) &&
    !!a.agbegin &&
    a.agbegin < p.createdAt &&
    a.aginactive === false &&
    a.agstatus === "Definitief" &&
    ["Bezichtiging", "Bezichtiging (planner)", "2e Bezichtiging"].includes(
      a.agtype || "",
    )
  );
}
export function netInvoices(
  invoices: {
    debiteurenFactuurId: number;
    status: string | null;
    amountExclCents: number;
    paidAt: Date | null;
    syncError: string | null;
  }[],
) {
  let invoiced = 0,
    paid = 0,
    excluded = 0;
  const seen = new Set<number>();
  for (const i of invoices) {
    if (
      seen.has(i.debiteurenFactuurId) ||
      i.syncError ||
      !["open", "overdue", "paid"].includes(i.status || "")
    ) {
      excluded++;
      continue;
    }
    seen.add(i.debiteurenFactuurId);
    invoiced += i.amountExclCents;
    if (i.status === "paid" && i.paidAt) paid += i.amountExclCents;
  }
  return { invoiced, paid, excluded, count: seen.size };
}
