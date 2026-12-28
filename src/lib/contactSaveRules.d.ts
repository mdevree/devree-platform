type Fields = Record<string, string>;
type Reply = { statusCode: number; body: unknown };
type Failure = {
  status: "error";
  code: string;
  reason: string;
  statusCode: number;
};
type Plan = {
  status: "ready";
  homeSkipped?: "invalid" | "occupied" | "shared" | "lookup_failed";
  homeField?: "mobile" | "phone";
  matchStrategy: string;
  fields: Fields;
  mauticContactId: number | null;
  method: "PATCH" | "POST";
  url: string;
};
type Written = { status: "written"; mauticContactId: number; url: string };
export function lookupRequests(fields: Fields): { kind: string; url: string }[];
export function resolveContact(
  fields: Fields,
  replies: Reply[],
  allowed: string[],
): Plan | Failure;
export function checkWrite(reply: Reply, plan: Plan): Written | Failure;
export function verifyContact(
  reply: Reply,
  written: Written,
):
  | {
      status: "ok";
      id: number;
      mauticContactId: number;
      needsWriteBack: boolean;
      matchStrategy: string;
      statusCode: number;
    }
  | Failure;
