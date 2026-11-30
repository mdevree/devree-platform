import { createHash } from "node:crypto";
import { exactMauticContacts, mauticFetch } from "./mautic";
import { prisma } from "./prisma";

type Result = { status: 200 | 409; body: Record<string, unknown> };

export async function resolveMailContact(email: string, createIfMissing: boolean): Promise<Result> {
  const lookup = async (): Promise<Result | null> => {
    const contacts = await exactMauticContacts("email", email);
    if (contacts.length > 1) return { status: 409, body: { error: "Meerdere kaarten bij dit e-mailadres" } };
    return contacts.length ? { status: 200, body: contacts[0] } : null;
  };
  if (!createIfMissing) return (await lookup()) ?? { status: 200, body: {} };

  // InnoDB holds the bucket row until the readback has finished. Hashing keeps addresses out of the lock table.
  const key = "mail_contact_lock:" + createHash("sha256").update(email).digest("hex").slice(0, 2);
  // Commit a new lock row before contacting Mautic. A failed readback must never
  // roll back the row while other requests are waiting for it.
  await prisma.$executeRaw`
    INSERT INTO app_settings (id, \`key\`, value, updatedAt) VALUES (UUID(), ${key}, 'true', UTC_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE id = id
  `;
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM app_settings WHERE \`key\` = ${key} FOR UPDATE`;
    const existing = await lookup();
    if (existing) return existing.status === 200 ? { ...existing, body: { ...existing.body, wasCreated: false } } : existing;
    const response = await mauticFetch("/api/contacts/new", {
      method: "POST", signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ email, lastname: email.split("@")[0] }),
    });
    if (!response.ok) throw Error("Mautic kon de e-mailkaart niet aanmaken");
    const id = Number((await response.json()).contact?.id);
    const saved = await lookup();
    if (!saved || saved.status !== 200 || Number(saved.body.id) !== id) throw Error("Aangemaakte e-mailkaart kon niet worden bevestigd");
    return { ...saved, body: { ...saved.body, wasCreated: true } };
  }, { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 45000 });
}
