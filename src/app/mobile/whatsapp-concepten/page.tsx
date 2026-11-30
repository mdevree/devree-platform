import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { personalWhatsAppAvailable } from "@/lib/whatsappMobileAccess";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isWhatsAppDraftId, whatsappDraftLoginPath } from "@/lib/whatsappDraftLinks";
import WhatsAppDrafts from "./WhatsAppDrafts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "WhatsApp-concepten · De Vree",
  manifest: "/whatsapp-concepten.webmanifest",
  icons: { apple: "/whatsapp-app-icon.png" },
  appleWebApp: { capable: true, title: "De Vree Concepten" },
};
export const viewport: Viewport = { themeColor: "#03543d" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ draft?: string | string[] }>;
}) {
  const { draft } = await searchParams;
  const draftId = typeof draft === "string" && isWhatsAppDraftId(draft) ? draft : undefined;
  const session = await auth();
  if (!session?.user?.id) redirect(whatsappDraftLoginPath(draftId));
  return <>{!draftId && personalWhatsAppAvailable(session.user.id) &&
    <nav className="mx-auto max-w-lg px-5 pt-4"><Link className="text-emerald-800 underline" href="/mobile/whatsapp-concepten/persoonlijk">Mijn persoonlijke WhatsApp beheren</Link></nav>}
    <WhatsAppDrafts key={draftId ?? "list"} draftId={draftId} /></>;
}
