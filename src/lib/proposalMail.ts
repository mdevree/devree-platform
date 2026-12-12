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
