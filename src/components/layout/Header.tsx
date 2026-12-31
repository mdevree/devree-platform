"use client";

import PersonalCallbacks from "@/components/pbx/PersonalCallbacks";
import { useSession, signOut } from "next-auth/react";
import {
  ArrowRightOnRectangleIcon,
  UserCircleIcon,
} from "@heroicons/react/24/outline";

export default function Header({showWorkday=false}:{showWorkday?:boolean}={}) {
  const { data: session } = useSession();

  return (
    <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center justify-between border-b border-gray-200 bg-white pl-24 pr-3 md:px-6 print:hidden">
      {session?.user?.id ? <PersonalCallbacks key={session.user.id}/> : <div/>}

      {/* Gebruiker info */}
      <div className="flex min-h-16 min-w-0 items-center gap-2 sm:gap-4">
        {session?.user && (
          <>
            {showWorkday && <a className="whitespace-nowrap text-sm font-medium text-primary hover:underline" href="/werkdag">Mijn werkdag</a>}
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <UserCircleIcon className="h-5 w-5 text-gray-400" />
              <span className="max-w-28 truncate font-medium text-gray-700 md:max-w-none">
                {session.user.name}
              </span>
              <span className="hidden sm:inline rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {session.user.role}
              </span>
            </div>
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700"
            >
              <ArrowRightOnRectangleIcon className="h-4 w-4" />
              <span className="sr-only sm:not-sr-only">Uitloggen</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
