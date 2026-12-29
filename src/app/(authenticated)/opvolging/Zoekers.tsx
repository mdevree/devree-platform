import { redirect } from "next/navigation";
import { whatsappMobileActor } from "@/lib/whatsappMobileAccess";
import { getZoekersBalie } from "@/lib/zoekersBalie";
import ZoekerWerk from "@/components/kansen/ZoekerWerk";
import ZoekersOverzicht from "@/components/kansen/ZoekersOverzicht";

export default async function ZoekersPage() {
  const sessie = await whatsappMobileActor();
  if (!sessie?.id) redirect("/login");

  const overzicht = await getZoekersBalie().catch(() => null);
  return (
    <div className="space-y-8">
      <ZoekerWerk regels={overzicht?.regels ?? []} />
      <section
        id="zoekers-opzoeken"
        className="scroll-mt-24"
        aria-labelledby="zoekers-kop"
      >
        <h2 id="zoekers-kop" className="text-xl font-semibold text-gray-950">
          Zoekers opzoeken
        </h2>
        {overzicht ? (
          <ZoekersOverzicht key={overzicht.peildatum} overzicht={overzicht} />
        ) : (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950"
          >
            Zoekopdrachten tijdelijk niet beschikbaar. Controleer de actuele
            opdracht in Realworks en vernieuw de pagina.
          </p>
        )}
      </section>
    </div>
  );
}
