import type { ExpectedSales } from "./expectedSales";
import type { ProposalWatch } from "./proposalWatch";

export const PROPOSAL_MAIL_KEY = "proposal_mail_watch_v1";

// A new offer never inherits a response from an earlier version of the same project.
export function attachMail(watch: ProposalWatch, raw: unknown): ProposalWatch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return watch;
  const snapshot = raw as Record<string, unknown>;
  if (typeof snapshot.checkedAt !== "string" || !Array.isArray(snapshot.signals)
    || !Array.isArray(snapshot.checkedIds)) return watch;
  const checked = Date.parse(snapshot.checkedAt);
  if (!Number.isFinite(checked) || checked > Date.parse(watch.checkedAt)) return watch;
  const covered = new Set(snapshot.checkedIds);
  const items = watch.items.map(item => {
    if (item.linkConflict || !covered.has(item.proposalId)) return item;
    const match = (snapshot.signals as unknown[]).find(s =>
      s && typeof s === "object" && "proposalId" in s && s.proposalId === item.proposalId
    ) as Record<string, unknown> | undefined;
    if (!match || typeof match.receivedAt !== "string") return item;
    const stamp = Date.parse(match.receivedAt);
    if (!(stamp > Date.parse(item.createdAt) && stamp <= checked)) return item;
    const kind = match.kind;
    if (kind !== "other_broker" && kind !== "verify_sender") return item;
    return { ...item, mailSignal: { kind, receivedAt: new Date(stamp).toISOString() } } as typeof item;
  });
  const complete = items.every(item => item.linkConflict || covered.has(item.proposalId));
  return { ...watch, items, mailCheckedAt: complete ? new Date(checked).toISOString() : null };
}

export function attachExpectedMail(watch: ExpectedSales, raw: unknown): ExpectedSales {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return watch;
  const { checkedAt, waitingIds, waitingSignals } = raw as Record<string, unknown>;
  if (typeof checkedAt !== "string" || !Array.isArray(waitingIds) || !Array.isArray(waitingSignals)) return watch;
  const checked = Date.parse(checkedAt);
  if (!(checked <= Date.parse(watch.checkedAt))) return watch;
  const covered = new Set(waitingIds);
  let complete = true;
  const items = watch.items.map(item => {
    const start = Date.parse(item.verbalAgreementAt ?? "");
    if (!covered.has(item.projectId) || !(start <= checked)) {
      complete = false;
      return item;
    }
    const match = waitingSignals.find(s => s?.projectId === item.projectId);
    if (!match || typeof match.receivedAt !== "string") return item;
    const at = Date.parse(match.receivedAt);
    if (!(at > start && at <= checked) || !["reply", "verify_sender"].includes(match.kind)) return item;
    const signal = {
      kind: "mail" as const, at: new Date(at).toISOString(), review: true,
      summary: match.kind === "reply"
        ? "Nieuwe e-mail. Lees het antwoord en controleer of de klant wil starten."
        : "Mogelijke e-mailreactie van een afwijkende afzender. Controleer de identiteit en het bericht.",
    };
    return { ...item, signals: [signal, ...item.signals].sort((a,b) => b.at.localeCompare(a.at)) };
  });
  return { ...watch, items, mailCheckedAt: complete ? new Date(checked).toISOString() : null };
}
