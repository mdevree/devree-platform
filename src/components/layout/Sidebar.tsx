"use client";

import {useState} from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  PhoneIcon,
  ClipboardDocumentListIcon,
  HomeIcon,
  DocumentTextIcon,
  ArrowTopRightOnSquareIcon,
  FolderIcon,
  UsersIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  MapPinIcon,
  UserGroupIcon,
  BuildingOfficeIcon,
  MagnifyingGlassCircleIcon,
  MegaphoneIcon,
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  ChatBubbleBottomCenterTextIcon,
  FireIcon,
  SparklesIcon,
  NewspaperIcon,
  ShieldCheckIcon,
  BanknotesIcon,
  BookOpenIcon,
} from "@heroicons/react/24/outline";

const navigation = [
  { name: "Dashboard", href: "/dashboard", icon: HomeIcon },
  { name: "Opvolging",href:"/opvolging",icon:ClipboardDocumentListIcon },
  { name: "Kansen", href: "/kansen", icon: FireIcon },
  { name: "Telefonie", href: "/telefonie", icon: PhoneIcon },
  { name: "Digitale medewerker", href: "/digitale-medewerker", icon: SparklesIcon },
  { name: "Kennisbank", href: "/kennisbank", icon: BookOpenIcon },
  { name: "Projecten", href: "/projecten", icon: FolderIcon },
  { name: "Debiteurencontrole", href: "/debiteurencontrole", icon: BanknotesIcon },
  { name: "Woningmeldingen", href: "/woningmeldingen", icon: HomeIcon },
  { name: "Contacten", href: "/contacten", icon: UsersIcon },
  { name: "Nieuwsbrief", href: "/nieuwsbrief", icon: NewspaperIcon },
  { name: "Pipeline", href: "/pipeline", icon: ChartBarIcon },
  { name: "Agenda", href: "/agenda", icon: CalendarDaysIcon },
  { name: "Taken", href: "/taken", icon: ClipboardDocumentListIcon },
  { name: "Buurttips", href: "/buurttips", icon: SparklesIcon },
  { name: "Buurtdata", href: "/buurtdata", icon: MapPinIcon },
  { name: "Contacten en leads", href: "/leads", icon: UserGroupIcon },
  { name: "Samenwerkingen", href: "/samenwerkingen", icon: BuildingOfficeIcon },
  { name: "Realiteitscan", href: "/realiteitscan", icon: MagnifyingGlassCircleIcon },
  { name: "Facebook Triggers", href: "/facebook-triggers", icon: MegaphoneIcon },
  { name: "WhatsApp", href: "/whatsapp", icon: ChatBubbleLeftRightIcon },
  { name: "Feedback", href: "/feedback", icon: ChatBubbleBottomCenterTextIcon },
  { name: "Systeemcontrole", href: "/systeemcontrole", icon: ShieldCheckIcon },
];


const externalLinks = [
  {
    name: "Facturatie",
    href: "/api/debiteuren/login",
    icon: DocumentTextIcon,
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const [menu,setMenu]=useState(false);

  return (
    <>
    <button className="fixed left-3 top-3 z-40 rounded-lg border bg-white px-3 py-2 text-sm md:hidden print:hidden" aria-expanded={menu} onClick={()=>setMenu(true)}>Menu</button>
    {menu&&<button aria-label="Sluit menu" onClick={()=>setMenu(false)} className="fixed inset-0 z-40 bg-slate-950/30 md:hidden"/>}
    <aside onKeyDown={e=>{if(e.key==="Escape")setMenu(false)}} className={`fixed left-0 top-0 z-40 ${menu?"flex":"hidden"} md:flex h-dvh w-64 flex-col border-r border-gray-200 bg-white print:hidden`}>
      {/* Logo */}
      <div className="flex h-16 items-center border-b border-gray-200 px-4">
        <Link href="/dashboard" onClick={()=>setMenu(false)} className="flex items-center">
          <Image
            src="https://www.devreemakelaardij.nl/wp-content/uploads/2026/01/LOGO-1.png"
            alt="De Vree Makelaardij"
            width={160}
            height={48}
            className="h-10 w-auto object-contain"
            priority
            unoptimized
          />
        </Link>
      </div>

      {/* Navigatie */}
      <nav onClick={()=>setMenu(false)} className="flex flex-1 flex-col gap-1 overflow-y-auto p-4">
        <p className="mb-2 px-3 text-xs font-medium uppercase tracking-wider text-gray-400">
          Menu
        </p>
        {navigation.map((item) => {
          const isActive = pathname.startsWith(item.href);

          return (
            <Link
              key={item.name}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-primary/10 text-primary"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              <item.icon className="h-5 w-5 flex-shrink-0" />
              {item.name}
            </Link>
          );
        })}

        {/* Instellingen */}
        <div className="mt-6 border-t border-gray-200 pt-4">
          <Link
            href="/instellingen"
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              pathname.startsWith("/instellingen")
                ? "bg-primary/10 text-primary"
                : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            }`}
          >
            <Cog6ToothIcon className="h-5 w-5 flex-shrink-0" />
            Instellingen
          </Link>
        </div>

        {/* Externe links */}
        <div className="mt-4 border-t border-gray-200 pt-4">
          <p className="mb-2 px-3 text-xs font-medium uppercase tracking-wider text-gray-400">
            Extern
          </p>
          {externalLinks.map((item) => (
            <a
              key={item.name}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
            >
              <item.icon className="h-5 w-5 flex-shrink-0" />
              {item.name}
              <ArrowTopRightOnSquareIcon className="ml-auto h-4 w-4 text-gray-400" />
            </a>
          ))}
        </div>
      </nav>
    </aside></>
  );
}
