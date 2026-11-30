"use client";
import { useEffect, useState } from "react";

export default function Pairing() {
  const [active, setActive] = useState(false);
  const [image, setImage] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!active) return;
    let closed = false, objectUrl = "";
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const res = await fetch("/api/mobile/whatsapp-persoonlijk/koppelen", { method:"POST", cache:"no-store" });
        if (closed) return;
        if (!res.ok) throw Error();
        if (res.headers.get("content-type")?.startsWith("image/png")) {
          const blob = await res.blob();
          if (closed) return;
          URL.revokeObjectURL(objectUrl);
          objectUrl = URL.createObjectURL(blob);
          setImage(objectUrl);
          setStatus("Open WhatsApp op je iPhone en kies Instellingen → Gekoppelde apparaten → Koppel een apparaat. Scan de code op dit scherm.");
        } else {
          const data = await res.json();
          if (closed) return;
          setImage(""); setStatus(data.state);
          if (data.state === "Gekoppeld") { setActive(false); return; }
        }
        timer = setTimeout(refresh, objectUrl ? 7000 : 2500);
      } catch {
        if (!closed) { setImage(""); setStatus("Koppeling tijdelijk niet beschikbaar. Probeer opnieuw."); setActive(false); }
      }
    }
    void refresh();
    return () => { closed = true; clearTimeout(timer); URL.revokeObjectURL(objectUrl); };
  }, [active]);
  return <section className="space-y-2"><button className="rounded bg-emerald-800 px-4 py-2 text-white" disabled={active}
    onClick={()=>setActive(true)}>Controleer of koppel mijn WhatsApp</button>
    <p aria-live="polite">{status}</p>
    {image && <img src={image} alt="Scan met WhatsApp op je eigen iPhone" width={270} height={270} />}</section>;
}
