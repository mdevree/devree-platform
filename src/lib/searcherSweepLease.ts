export const SWEEP_INTERVAL = 6 * 60 * 60 * 1000;
export const SWEEP_LEASE = 10 * 60 * 1000;
export type SweepState = {
  activeIds?: string[];
  resultTotal?: number;
  resultIds?: string[];
  ids: string[];
  index: number;
  phase: string;
  page: number;
  startedAt: string;
};
export type SweepLease = {
  protocol?: number;
  runId?: string;
  lastActiveIds?: string[];
  reviewIds?: string[];
  lastReviewIds?: string[];
  managedIds?: string[];
  receipt?: import("./zoekerProtocol").Ack;
  owner?: string;
  token?: string;
  expiresAt?: number;
  nextRunAt?: number;
  knownIds?: string[];
  state?: SweepState | null;
};
export function claimSweep(
  current: SweepLease,
  owner: string,
  now: number,
  token: string,
) {
  if (
    (current.nextRunAt || 0) > now ||
    ((current.expiresAt || 0) > now && current.owner !== owner)
  )
    return null;
  const renewed = current.owner === owner && (current.expiresAt || 0) > now;
  return {
    ...current,
    owner,
    token: renewed ? current.token : token,
    expiresAt: now + SWEEP_LEASE,
  };
}
export function ownsSweep(
  current: SweepLease,
  owner: string,
  token: string,
  now: number,
) {
  return (
    typeof token === "string" &&
    !!token &&
    typeof owner === "string" &&
    !!owner &&
    current.owner === owner &&
    current.token === token &&
    (current.expiresAt || 0) > now
  );
}
