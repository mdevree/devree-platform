import { createHash } from "node:crypto";

// Only an explicitly registered direction and pair of Dutch telephone numbers is office history.
export function officeCallKey(direction: string, caller: string, destination: string): string | null {
  if (direction !== "inbound" && direction !== "outbound") return null;
  const normalize = (value: string) => {
    if (!/^[+\d ().-]+$/.test(value)) return null;
    const match = value.replace(/[^\d]/g, "").match(/^(?:0031|31|0)([1-9]\d{8})$/);
    return match?.[1] ?? null;
  };
  const from = normalize(caller);
  const to = normalize(destination);
  if (!from || !to) return null;
  const digest = createHash("sha256").update([direction, from, to].join("|")).digest("hex");
  return "office_call_route:" + digest;
}
