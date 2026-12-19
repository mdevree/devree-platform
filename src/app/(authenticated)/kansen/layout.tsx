"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const onderdelen = [
  ["/kansen", "Opvolgkansen"],
  ["/kansen/zoekers", "Zoekers"],
  ["/kansen/vroege-signalen", "Vroege signalen"],
] as const;

export default function KansenLayout({ children }: { children: React.ReactNode }) {
  const pad = usePathname();
  return (
    <div className="space-y-5">
      <nav aria-label="Kansen onderdelen" className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
        {onderdelen.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            aria-current={pad === href ? "page" : undefined}
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-white"
          >
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
