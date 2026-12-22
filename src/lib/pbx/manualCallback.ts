import { normalizePbxPhone } from "./core";

type CallSource = {id:string; direction:string; reason?:string|null; callerNumber:string};

export function callbackSource(call: CallSource) {
  // Private transcription rows can never be promoted into a shared request.
  if (call.direction !== "inbound" || call.id.startsWith("pbxspraak-") || call.reason === "pbx-201") return null;
  if (!/^[a-zA-Z0-9_-]{1,90}$/.test(call.id)) return null;
  const phone = normalizePbxPhone(call.callerNumber);
  return phone ? { phone, key: "call:" + call.id } : null;
}

export function callbackForm(input: unknown, now = new Date()) {
  if (!input || typeof input !== "object") return null;
  const { assigneeId, note, dueDate } = input as Record<string,unknown>;
  if (typeof assigneeId !== "string" || !/^[a-zA-Z0-9_-]{1,90}$/.test(assigneeId)) return null;
  if (typeof note !== "string" || note.length > 2000) return null;
  if (dueDate !== null && (typeof dueDate !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(dueDate) ||
      !Number.isFinite(Date.parse(dueDate)) || Date.parse(dueDate) <= +now ||
      new Date(dueDate).toISOString() !== dueDate)) return null;
  return { assigneeId, note: note.trim(), dueDate: dueDate ? new Date(dueDate) : null };
}
