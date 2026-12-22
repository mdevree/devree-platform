import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// Use the same committed row as viewingContactImport. Also covers partial identities
// (only a code, an email or a system ID), across tabs and different worker processes.
export async function contactWrite<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  const key = "agenda_contact_import_lock";
  await prisma.$executeRaw`INSERT IGNORE INTO app_settings (id, \`key\`, value, updatedAt) VALUES (UUID(), ${key}, 'true',UTC_TIMESTAMP(3))`;
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM app_settings WHERE \`key\`=${key} FOR UPDATE`;
      if (rows.length !== 1) throw Error("Geen contactslot");
      return work(tx);
    },
    { isolationLevel: "ReadCommitted", timeout: 90000, maxWait: 10000 },
  );
}

// Commit before the HTTP request. A disconnected worker cannot roll back Mautic.
// A later request may resolve the marker only after a positive readback.
export function creationKeys(values: (string | undefined)[]) {
  return [
    ...new Set(
      values
        .filter((v): v is string => Boolean(v))
        .map(
          (v) =>
            "contact_pending:" +
            createHash("sha256").update(v.toLowerCase()).digest("hex"),
        ),
    ),
  ];
}
export async function reserveCreation(keys: string[]) {
  if (!keys.length) throw Error("Geen sleutel voor aanmaak");
  await prisma.appSetting.createMany({
    data: keys.map((key) => ({ key, value: true })),
  });
}
export async function confirmedCreation(
  tx: Prisma.TransactionClient,
  keys: string[],
) {
  if (keys.length)
    await tx.appSetting.deleteMany({ where: { key: { in: keys } } });
}
