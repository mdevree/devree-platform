import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

type Fields = Record<string, unknown>;
type Project = {
  id: string;
  realworksId: string | null;
  realworksSystemId: string | null;
  realworksProjectSystemId: string | null;
  cancelledAt: Date | null;
  projectStatus: string | null;
};
const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// A browser save is observed BEFORE the CRM acknowledges it. Never write these
// roles to project_contacts: its members are recipients of seller communications.
export function buyerObservation(fields: Fields, p: Project, now: Date) {
  const systemid = str(fields._systemid),
    code = str(fields.objectcode) || str(fields.lisnr);
  const capturedAt = new Date(str(fields.capturedAt));
  const state = str(fields.lisstate);
  const seller = str(fields.lisrcode);
  if (
    !/^[1-9]\d{0,17}$/.test(systemid) ||
    !/^SE\d{4,8}$/.test(code) ||
    code !== p.realworksId ||
    systemid !== p.realworksSystemId ||
    (str(fields.lisnr) && str(fields.lisnr) !== code) ||
    (p.realworksProjectSystemId &&
      str(fields.project_systemid) &&
      str(fields.project_systemid) !== p.realworksProjectSystemId) ||
    p.cancelledAt ||
    p.projectStatus === "GEANNULEERD" ||
    !Number.isFinite(+capturedAt) ||
    +capturedAt > +now + 60000 ||
    !/^\d+$/.test(state) ||
    state === "11" ||
    /huur|per (maand|jaar|week)|geannuleerd/i.test(
      str(fields.lissalecon_label) + " " + str(fields.lisstate_label),
    ) ||
    (state === "6" &&
      fields.lisstate_label &&
      !/^verkocht$/i.test(str(fields.lisstate_label)))
  )
    return;
  if (
    !/^[1-9]\d{0,17}$/.test(seller) ||
    (str(fields.lisrcode_input) && seller !== str(fields.lisrcode_input))
  )
    return;
  const keys: string[] = [];
  for (const key of ["lisstbuyer", "lisstbuypa"]) {
    const value = str(fields[key]),
      input = str(fields[key + "_input"]);
    if (input && value !== input) return;
    if (!value) continue;
    if (!/^[1-9]\d{0,17}$/.test(value) || value === seller) return;
    keys.push(sha("rw-buyer/v1/" + value));
  }
  // Missing fields in a partial save must not undo existing evidence.
  if (!str(fields.lisstbuyer)) return;
  const payload = {
    projectId: p.id,
    code,
    keys: [...new Set(keys)].sort(),
    state,
  };
  const payloadHash = sha(
    JSON.stringify(["sale.buyer.v1", systemid, capturedAt, payload]),
  );
  return {
    eventType: "sale.buyer.v1",
    source: "realworks_browserext",
    systemid,
    capturedAt,
    payloadHash,
    payload,
  };
}

export async function recordBuyer(
  tx: Prisma.TransactionClient,
  fields: Fields,
  p: Project,
) {
  const row = buyerObservation(fields, p, new Date());
  if (row)
    await tx.realworksSyncEvent.createMany({
      data: [row],
      skipDuplicates: true,
    });
}
