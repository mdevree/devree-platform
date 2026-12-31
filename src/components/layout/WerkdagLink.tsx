"use client";
import { useEffect, useState } from "react";
import { dossierCode } from "@/lib/werkdag/live";
import { usePathname } from "next/navigation";

export default function WerkdagLink() {
  const path = usePathname();
  const onDay = path === "/werkdag";
  const project = /^\/projecten\/(c[a-z0-9]{20,30})(?:\/|$)/i.exec(path)?.[1];
  const [hint, show] = useState("");
  useEffect(() => {
    if (onDay) return;
    const controller = new AbortController();
    let last = 0;
    async function check() {
      if (document.hidden || !document.hasFocus() || Date.now() - last < 30000)
        return;
      last = Date.now();
      try {
        const r = await fetch("/api/werkdag", {
          method: "POST",
          cache: "no-store",
          headers: { "X-Werkdag": "1", "Content-Type": "application/json" },
          body: JSON.stringify({ action: "vragen" }),
          signal: controller.signal,
        });
        const data = r.ok ? await r.json() : null;
        if (!controller.signal.aborted) show(data?.hint || "");
      } catch {
        if (!controller.signal.aborted) show("");
      }
    }
    const first = setTimeout(check, 900);
    const timer = setInterval(check, 60000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      controller.abort();
    };
  }, [onDay]);
  return (
    <a
      className="text-sm font-medium text-primary hover:underline"
      href="/werkdag"
    >
      Mijn werkdag
      {project && (
        <span className="block text-xs text-gray-500">
          Dossier · {dossierCode(project)}
        </span>
      )}
      {!onDay && hint && (
        <span className="block rounded bg-amber-50 px-1 text-xs text-amber-900">
          {hint}
        </span>
      )}
    </a>
  );
}
