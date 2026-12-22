import { contactWrite, creationKeys, reserveCreation, confirmedCreation } from "./contactWrite";
import { exactMauticContacts, mauticFetch } from "./mautic";


type Result = { status: 200 | 409; body: Record<string, unknown> };

export async function resolveMailContact(email: string, createIfMissing: boolean): Promise<Result> {
  const lookup = async (): Promise<Result | null> => {
    const contacts = await exactMauticContacts("email", email);
    if (contacts.length > 1) return { status: 409, body: { error: "Meerdere kaarten bij dit e-mailadres" } };
    return contacts.length ? { status: 200, body: contacts[0] } : null;
  };
  if (!createIfMissing) return (await lookup()) ?? { status: 200, body: {} };

  const keys = creationKeys(["mail:"+email]);
  return contactWrite(async tx => {
    const existing = await lookup();
    if (existing?.status === 200) await confirmedCreation(tx,keys);
    if (existing) return existing.status === 200 ? { ...existing, body: { ...existing.body, wasCreated: false } } : existing;
    await reserveCreation(keys);
    const response = await mauticFetch("/api/contacts/new", {
      method: "POST", signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ email, lastname: email.split("@")[0] }),
    });
    if (!response.ok) throw Error("Mautic kon de e-mailkaart niet aanmaken");
    const id = Number((await response.json()).contact?.id);
    const saved = await lookup();
    if (!saved || saved.status !== 200 || Number(saved.body.id) !== id) throw Error("Aangemaakte e-mailkaart kon niet worden bevestigd");
    await confirmedCreation(tx,keys);
    return { ...saved, body: { ...saved.body, wasCreated: true } };
  });
}
