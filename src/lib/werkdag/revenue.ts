import { netInvoices } from "../office/source";
type Invoice = Parameters<typeof netInvoices>[0][number] & {
  projectId: string;
};
export function revenue(times: Map<string, number>, invoices: Invoice[]) {
  const groups = new Map<string, Invoice[]>();
  const count = new Map<number, number>();
  for (const i of invoices) {
    count.set(
      i.debiteurenFactuurId,
      (count.get(i.debiteurenFactuurId) || 0) + 1,
    );
    if (!groups.has(i.projectId)) groups.set(i.projectId, []);
    groups.get(i.projectId)!.push(i);
  }
  return [...new Set([...times.keys(), ...groups.keys()])]
    .filter(Boolean)
    .map((id) => {
      const items = groups.get(id) || [];
      const safe = items.filter((i) => count.get(i.debiteurenFactuurId) === 1);
      const { count: n, invoiced, excluded } = netInvoices(safe);
      return {
        id,
        ms: times.get(id) || 0,
        amount: n ? invoiced : null,
        count: n,
        excluded: excluded + items.length - safe.length,
      };
    })
    .sort((a, b) => b.ms - a.ms);
}
