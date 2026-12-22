import { createHash } from "node:crypto";
import { PrismaClient, type Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// Waiting requests must not occupy every database connection while the writer
// needs an independent commit. The row lock below still coordinates processes.
const state = globalThis as typeof globalThis & {
  contactTail?: Promise<void>;
  contactReservations?: PrismaClient;
};
function reservations() {
  if (!state.contactReservations) {
    const address = new URL(process.env.DATABASE_URL!);
    address.searchParams.set("connection_limit", "1");
    state.contactReservations = new PrismaClient({
      datasourceUrl: address.toString(),
    });
  }
  return state.contactReservations;
}

export async function contactWrite<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  const start = Date.now();
  const task = (state.contactTail ?? Promise.resolve()).then(() => {
    if (Date.now() - start > 45000) throw Error("Contactwachtrij bezet");
    return lockedContactWrite(work);
  });
  state.contactTail = task.then(
    () => {},
    () => {},
  );
  return task;
}

// Use the same committed row as viewingContactImport. Also covers partial identities
// (only a code, an email or a system ID), across tabs and different worker processes.
async function lockedContactWrite<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  const key = "agenda_contact_import_lock";
  // Do not request a duplicate-key insert lock on every save. Two processes
  // can otherwise deadlock against the writer recording a reservation.
  const readLock = () =>
    prisma.appSetting.findUnique({ where: { key }, select: { id: true } });
  let lock = await readLock();
  if (!lock) {
    try {
      lock = await prisma.appSetting.create({
        data: { key, value: true },
        select: { id: true },
      });
    } catch (error) {
      // Only a concurrent initializer is recoverable, before any external write.
      lock = await readLock();
      if (!lock) throw error;
    }
  }
  const lockId = lock.id;
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM app_settings WHERE id=${lockId} AND \`key\`=${key} FOR UPDATE`;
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
  await reservations().appSetting.createMany({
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
