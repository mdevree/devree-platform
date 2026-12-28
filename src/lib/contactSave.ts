import { phoneCandidates } from "./phoneContactSave";
import { mauticFetch } from "./mautic";
import {
  contactWrite,
  creationKeys,
  reserveCreation,
  confirmedCreation,
} from "./contactWrite";
import {
  lookupRequests,
  resolveContact,
  checkWrite,
  verifyContact,
} from "./contactSaveRules";
import allowed from "../../n8n/lib/realworks-contact-fields.json";
import { isCompleteEmail } from "./realworksSync";

export function mappedContact(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const fields: Record<string, string> = {};
  for (const k of [...allowed, "_mauticContactId", "_homePhone"]) {
    const v = (input as Record<string, unknown>)[k];
    if (v == null || v === "") continue;
    if (typeof v !== "string" && typeof v !== "number") return null;
    if (String(v).trim()) fields[k] = String(v).trim();
  }
  for (const key of ["systemid", "realworks_code", "_mauticContactId"]) {
    if (/^(0|null|undefined)$/i.test(fields[key] || "")) delete fields[key];
  }
  if (fields._mauticContactId && !/^[1-9]\d*$/.test(fields._mauticContactId))
    return null;
  if (fields.email && !isCompleteEmail(fields.email)) return null;
  if (
    !fields.email &&
    (!(fields.realworks_code || fields.systemid) ||
      !(fields.firstname || fields.lastname))
  )
    return null;
  return fields;
}
function failure(code: string, reason: string, statusCode = 409) {
  return { status: "error", code, reason, statusCode } as const;
}
export async function saveMappedContact(
  fields: Record<string, string>,
  preview = false,
) {
  return contactWrite(async (tx) => {
    const signal = AbortSignal.timeout(42000);
    async function request(url: string, options: RequestInit = {}) {
      const u = new URL(url);
      if (
        u.origin !== "https://connect.devreemakelaardij.nl" ||
        !u.pathname.startsWith("/api/contacts")
      )
        throw Error("Onverwachte contactroute");
      const res = await mauticFetch(u.pathname + u.search, {
        ...options,
        signal,
        cache: "no-store",
      });
      return {
        statusCode: res.status,
        body: await res.json().catch(() => null),
      };
    }
    async function lookup() {
      const replies = await Promise.all(
        lookupRequests(fields).map((q) => request(q.url)),
      );
      return resolveContact(fields, replies, allowed);
    }
    const plan = await lookup();
    if (plan.status === "error") return plan;
    if (plan.homeField) {
      const owners = await phoneCandidates({
        firstname: "", lastname: "", phone: plan.fields[plan.homeField],
      }).catch(() => null);
      if (!owners || owners.some(card => card.id !== plan.mauticContactId)) {
        plan.homeSkipped = owners ? "shared" : "lookup_failed";
        delete plan.fields[plan.homeField];
        delete plan.homeField;
      }
    }
    if (preview)
      return {
        status: "preview",
        method: plan.method,
        mauticContactId: plan.mauticContactId,
        matchStrategy: plan.matchStrategy,
        homeField: plan.homeField,
        homeSkipped: plan.homeSkipped,
      } as const;
    const taskWhere = {
      realworksRelationId: fields.systemid,
      fieldName: "field1",
      taskType: "write_field",
    };
    const pending = fields.systemid
      ? await tx.realworksTask.findMany({
          where: { ...taskWhere, status: { in: ["pending", "processing"] } },
        })
      : [];
    if (pending.some((t) => t.fieldValue !== String(plan.mauticContactId)))
      return failure(
        "queue_conflict",
        "Er staat een afwijkende terugschrijftaak klaar.",
      );
    const keys = creationKeys([
      fields.systemid && "sys:" + fields.systemid,
      fields.realworks_code && "rw:" + fields.realworks_code,
      fields.email && "mail:" + fields.email,
    ]);
    if (plan.method === "POST") await reserveCreation(keys);
    const written = checkWrite(
      await request(plan.url, {
        method: plan.method,
        body: JSON.stringify(plan.fields),
      }),
      plan,
    );
    if (written.status === "error") return written;
    const verified = verifyContact(await request(written.url), written);
    if (verified.status === "error") return verified;
    if (plan.method === "POST") {
      const after = await lookup();
      if (after.status === "error") return after;
      if (after.mauticContactId !== verified.mauticContactId)
        return failure(
          "unconfirmed_identity",
          "Identiteit na opslag niet eenduidig.",
          502,
        );
    }
    if (verified.needsWriteBack && !pending.length) {
      const fieldValue = String(verified.mauticContactId);
      const recent = await tx.realworksTask.findFirst({
        where: {
          ...taskWhere,
          status: "done",
          fieldValue,
          processedAt: { gt: new Date(Date.now() - 60000) },
        },
      });
      if (!recent)
        await tx.realworksTask.create({ data: { ...taskWhere, fieldValue } });
    }
    await confirmedCreation(tx, keys);
    return { ...verified, needsWriteBack: false, homeField: plan.homeField, homeSkipped: plan.homeSkipped };
  });
}
