import { notFound } from "next/navigation";
import {canReadBids,getBids} from "@/lib/biedingenStore";
import {BidList} from "@/components/projecten/Biedingen";
import ImportPanel from "./ImportPanel";
export default async function Biedingen(){
  if(!await canReadBids())notFound();
  const rows=await getBids();
  const linked=rows.filter(b=>b.projectId);
  const check=rows.filter(b=>!b.projectId);
  return <main className="space-y-5">
    <h1 className="text-2xl font-bold">Biedingen uit Realworks</h1>
    <p>Laatste waarneming per biedings-ID. Een geopend overzicht kan onvolledig zijn. Controleer de actuele stand en de volledige voorwaarden in Realworks.</p>
    <ImportPanel/>
    <section className="rounded-xl border bg-white p-4"><h2 className="font-semibold">Gekoppeld aan verkoopprojecten ({linked.length})</h2><BidList rows={linked} overview/></section>
    <details className="rounded-xl border bg-white p-4"><summary className="cursor-pointer font-semibold">Te controleren ({check.length})</summary>
      <p className="py-2">Geen eenduidige koppeling. Deze biedingen blijven buiten de dossiercontext.</p><BidList rows={check} overview/></details>
  </main>
}
