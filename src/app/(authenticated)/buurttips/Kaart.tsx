"use client";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Tip } from "@/lib/buurttips";

export default function Kaart({
  tips,
  selectie,
  kies,
  filter,
}: {
  tips: Tip[];
  selectie: string;
  kies: (id: string) => void;
  filter: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const kaart = useRef<L.Map | null>(null);
  const vorige = useRef<string | null>(null);
  useEffect(() => {
    const map = L.map(element.current!, {
      scrollWheelZoom: false,
      minZoom: 9,
      maxZoom: 18,
    }).setView([51.855, 4.23], 10);
    kaart.current = map;
    L.tileLayer(
      "https://service.pdok.nl/kadaster/brt-achtergrondkaart/wmts/v2_0/pastel/EPSG:3857/{z}/{x}/{y}.png",
      {
        attribution: "© Kadaster · BRT / PDOK",
        maxNativeZoom: 16,
        maxZoom: 18,
        referrerPolicy: "no-referrer",
      },
    ).addTo(map);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element.current!);
    return () => {
      observer.disconnect();
      map.remove();
      kaart.current = null;
      vorige.current = null;
    };
  }, []);
  useEffect(() => {
    const map = kaart.current!;
    const layer = L.layerGroup().addTo(map);
    if (tips.length && vorige.current !== filter) {
      map.fitBounds(L.latLngBounds(tips.map((t) => [t.lat, t.lon])), {
        padding: [30, 30],
        maxZoom: 15,
        animate: false,
      });
      vorige.current = filter;
    }
    const actief = tips.find((t) => t.id === selectie);
    if (actief)
      map.panInside([actief.lat, actief.lon], {
        padding: [40, 40],
        animate: false,
      });
    function render() {
      layer.clearLayers();
      const groepen = new Map<string, Tip[]>();
      for (const tip of tips) {
        const p = map.project([tip.lat, tip.lon]);
        const key = [Math.floor(p.x / 32), Math.floor(p.y / 32)].join("/");
        if (!groepen.has(key)) groepen.set(key, []);
        groepen.get(key)!.push(tip);
      }
      for (const groep of groepen.values()) {
        const gekozen = groep.find((t) => t.id === selectie);
        const t = gekozen ?? groep[0],
          meer = groep.length > 1;
        const titel = meer ? groep.length + " tips in dit gebied" : t.titel;
        const knop = document.createElement("span");
        knop.textContent = meer ? String(groep.length) : "";
        knop.style.cssText =
          "display:grid;place-items:center;width:100%;height:100%;border-radius:100%;border:2px solid white;color:white;font:bold 12px sans-serif;box-shadow:0 1px 5px #20405c66;background:" +
          (gekozen ? "#b34013" : meer ? "#143d5b" : "#057970");
        const size = meer ? 32 : gekozen ? 24 : 17;
        const marker = L.marker([t.lat, t.lon], {
          icon: L.divIcon({
            html: knop,
            className: "",
            iconSize: [size, size],
          }),
          title: titel,
          alt: titel,
          zIndexOffset: gekozen ? 1000 : 0,
        });
        marker
          .on("click", () => {
            if (meer && map.getZoom() < 18) {
              map.setView([t.lat, t.lon], Math.min(18, map.getZoom() + 2));
              return;
            }
            if (!meer) {
              kies(t.id);
              return;
            }
            const lijst = document.createElement("div");
            for (const item of groep) {
              const b = document.createElement("button");
              b.textContent = item.titel;
              b.className = "block p-2 text-left underline";
              b.onclick = () => {
                map.closePopup();
                kies(item.id);
              };
              lijst.append(b);
            }
            L.popup({ maxHeight: 180 })
              .setLatLng([t.lat, t.lon])
              .setContent(lijst)
              .openOn(map);
          })
          .addTo(layer);
      }
    }
    render();
    map.on("zoomend", render);
    return () => {
      map.off("zoomend", render);
      map.closePopup();
      layer.remove();
    };
  }, [tips, selectie, kies, filter]);
  return (
    <div
      ref={element}
      role="region"
      aria-label="Buurttips op de kaart"
      className="isolate h-[300px] w-full rounded-xl border border-slate-200 lg:h-[48vh]"
    />
  );
}
