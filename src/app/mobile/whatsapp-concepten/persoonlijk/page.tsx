import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { discardPendingWhatsAppReply } from "@/lib/whatsappReplies";
import { getContactFull } from "@/lib/mautic";
import { toWhatsAppJid } from "@/lib/phone";
import { normalizeReplyChatId } from "@/lib/whatsappReplyEvents";
import { inclusionTag, personalChatHash } from "@/lib/whatsappPersonalContacts";
import Pairing from "./Pairing";

const path = "/mobile/whatsapp-concepten/persoonlijk";
async function setEnabled(form: FormData) {
  "use server";
  const actor = await whatsappMobileActor();
  if (!actor?.personal) notFound();
  const contactId = Number(form.get("contact"));
  if (!Number.isSafeInteger(contactId) || contactId <= 0) notFound();
  const where = { ownerUserId: actor.id, contactId };
  const enabled = form.get("enable") === "yes";
  const updated = await prisma.waPersonalContact.updateMany({ where: { ...where, enabled: !enabled }, data: { enabled, since: new Date() } });
  if (updated.count) {
    if (!enabled) {
      const drafts = await prisma.waReplyDraft.findMany({ where: { account:"personal", ownerUserId:actor.id,
        mauticContactId:contactId, status:{in:["pending","ready","failed"]} },select:{threadId:true,id:true,revision:true} });
      for (const draft of drafts) await discardPendingWhatsAppReply(draft.threadId, draft);
    }
  }
  revalidatePath(path);
}

async function addContact(form: FormData) {
  "use server";
  const actor = await whatsappMobileActor();
  if (!actor?.personal) notFound();
  const id = Number(form.get("id"));
  const contact = Number.isSafeInteger(id) && id > 0 ? await getContactFull(id, AbortSignal.timeout(6000)) : null;
  const jid = toWhatsAppJid(contact?.mobile || contact?.phone || "");
  const chat = jid && normalizeReplyChatId(jid);
  const tags = contact?.tags.map(t=>t.toLowerCase()) ?? [];
  if (!chat || !contact || contact.id !== id || !tags.includes(inclusionTag) ||
    tags.includes((process.env.WHATSAPP_REPLY_PERSONAL_EXCLUSION_TAG || "whatsapp-persoonlijk-uitsluiten").toLowerCase()))
    redirect(path+"?result=controle");
  const result = await prisma.waPersonalContact.createMany({data:[{ownerUserId:actor.id, chatHash:personalChatHash(chat),
    contactId:id, since:new Date(), name:[contact.firstname,contact.lastname].filter(Boolean).join(" ")}],skipDuplicates:true});
  revalidatePath(path);
  redirect(path+(result.count ? "?result=toegevoegd" : "?result=bestaat"));
}

export default async function PersonalSettings({searchParams}:{searchParams:Promise<{result?:string}>}) {
  const actor = await whatsappMobileActor();
  if (!actor) redirect("/login?callbackUrl="+encodeURIComponent(path));
  if (!actor.personal) notFound();
  const {result} = await searchParams;
  const contacts = await prisma.waPersonalContact.findMany({ where: { ownerUserId:actor.id },
    select:{ contactId:true,name:true,enabled:true },orderBy:{name:"asc"} });
  return <main className="mx-auto max-w-lg space-y-6 p-5"><Link href="/mobile/whatsapp-concepten">← WhatsApp-concepten</Link>
    <h1 className="text-2xl font-bold">Mijn persoonlijke WhatsApp</h1><Pairing />
    <h2 className="text-lg font-semibold">Contacten voor concepten</h2>
    {contacts.map(c=><form key={c.contactId} action={setEnabled} className="flex items-center justify-between border-b pb-3">
      <span>{c.name} · {c.enabled ? "Aan" : "Gepauzeerd"}</span><input type="hidden" name="contact" value={c.contactId}/>
      <button className="rounded border px-3 py-1" name="enable" value={c.enabled?"no":"yes"}>{c.enabled?"Pauzeren":"Aanzetten"}</button></form>)}
    <details><summary>Contact toevoegen</summary><form action={addContact} className="space-y-2 py-2">
      <p>Controleer het mobiele nummer op de Mautic-kaart en geef die kaart de tag privé-whatsapp-concepten.</p>
      <label>Mautic-contactnummer <input type="number" min="1" name="id" required className="w-24 rounded border p-1"/></label>
      <button className="rounded border px-3 py-1">Toevoegen</button></form></details>
    <p aria-live="polite">{result==="controle" ? "Controleer het nummer, de tag en de uitsluitingen op de kaart." :
      result==="bestaat" ? "Dit contact of telefoonnummer staat al in je selectie." : result==="toegevoegd" ? "Contact toegevoegd." : ""}</p></main>;
}
