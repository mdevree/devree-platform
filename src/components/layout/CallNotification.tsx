"use client";

import { useEffect, useState, useCallback } from "react";
import {
  PhoneArrowDownLeftIcon,
  PhoneArrowUpRightIcon,
  XMarkIcon,
  UserPlusIcon,
  UserIcon,
  FolderIcon,
  ClockIcon,
} from "@heroicons/react/24/outline";

import Doorgave, {type Meeting} from "@/components/pbx/Doorgave";
import CallbackDialog, { type Incoming } from "@/components/pbx/CallbackDialog";
import { callbackSource } from "@/lib/pbx/manualCallback";

interface CallEventData {
  preview?: boolean;
  id?: string;
  callId: string;
  timestamp: string;
  status: string;
  reason?: string;
  direction: string;
  callerNumber: string;
  callerName?: string;
  destinationNumber: string;
  destinationUser?: string;
  mauticContactId?: number;
  contactName?: string;
  contactFound: boolean;
  projectId?: string;
  projectName?: string;
  projectStatus?: string;
}

function formatCallTime(timestamp: string) {
  return new Intl.DateTimeFormat("nl-NL", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function buildProjectLink(call: CallEventData, displayNumber: string) {
  const params = new URLSearchParams();
  if (call.id) params.set("projectCall", call.id);
  if (call.projectId) params.set("projectId", call.projectId);
  params.set("search", displayNumber);
  return `/telefonie?${params.toString()}`;
}

export default function CallNotification() {
  const [callback, setCallback] = useState<Incoming | null>(null);
  const [calls, setCalls] = useState<CallEventData[]>([]);
  const close = useCallback(
    (id: string) => setCalls((list) => list.filter((c) => c.callId !== id)),
    [],
  );
  useEffect(() => {
    const source = new EventSource("/api/calls/stream");
    const dismissed = new Set<string>();
    source.onmessage = (event) => {
      try {
        const { type, data } = JSON.parse(event.data);
        if (!data?.callId) return;
        const same = (c: CallEventData) => c.callId === data.callId;
        if (type === "call-withdraw") {
          setCalls((list) => list.filter((c) => !same(c) || !c.preview));
          return;
        }
        if (type === "call-ended") {
          dismissed.delete(data.callId);
          setCalls((list) => list.map((c) => (same(c) ? data : c)));
        } else if (type === "call-ringing" || type === "call-preview") {
          if (dismissed.has(data.callId)) return;
          const row = { ...data, preview: type === "call-preview" };
          setCalls((list) =>
            list.some(same)
              ? list.map((c) =>
                  same(c) && !row.preview && c.status !== "ended" ? row : c,
                )
              : [row, ...list].slice(0, 5),
          );
        }
      } catch {
        /* Ignore unrelated notifications. */
      }
    };
    const dismiss = (evt: Event) => {
      if (dismissed.size > 100) dismissed.clear();
      dismissed.add((evt as CustomEvent<string>).detail);
    };
    window.addEventListener("dv-close-ring", dismiss);
    return () => {
      source.close();
      window.removeEventListener("dv-close-ring", dismiss);
    };
  }, []);
  return (
    <>
      {callback && (
        <CallbackDialog call={callback} close={() => setCallback(null)} />
      )}
      {calls.length > 0 && (
        <div className="fixed right-3 top-20 z-50 grid max-h-[80vh] w-80 max-w-[94vw] gap-3 overflow-y-auto md:right-6 print:hidden">
          {calls.map((c) => (
            <Notification
              key={c.callId}
              activeCall={c}
              close={close}
              setCallback={setCallback}
            />
          ))}
        </div>
      )}
    </>
  );
}

function Notification({
  activeCall,
  close,
  setCallback,
}: {
  activeCall: CallEventData;
  close: (id: string) => void;
  setCallback: (call: Incoming) => void;
}) {
  const [card, setCard] = useState<{
    lines: string[];
    meetings?: Meeting[];
    contactId?: number;
    shared: boolean;
    hasContext: boolean;
    personal?: import("@/lib/profile/card").Personal;
    project?: string;
    phone: string;
  } | null>(null);
  const phone = activeCall.callerNumber;
  const conflict =
    card &&
    (card.shared ||
      card.phone !== phone ||
      (!activeCall.preview && card.contactId !== activeCall.mauticContactId));
  const lines =
    activeCall.direction !== "inbound"
      ? []
      : conflict
        ? ["Controleer wie er belt voordat je een klantkaart kiest."]
        : card?.lines || [];
  const ended = activeCall.status === "ended";
  const { callId, direction } = activeCall;
  const dismissCall = () => {
    if (!ended)
      window.dispatchEvent(
        new CustomEvent("dv-close-ring", { detail: callId }),
      );
    close(callId);
  };
  useEffect(() => {
    const timer = setTimeout(() => close(callId), ended ? 8000 : 30000);
    return () => clearTimeout(timer);
  }, [callId, ended, close]);
  useEffect(() => {
    if (ended || direction !== "inbound") return;
    const controller = new AbortController();
    fetch("/api/calls/briefing?callId=" + encodeURIComponent(callId), {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.lines))
          setCard({
            ...data,
            phone,
            project: activeCall.projectId,
            lines: data.lines.slice(0, 3),
          });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [
    callId,
    ended,
    direction,
    phone,
    activeCall.preview,
    activeCall.mauticContactId,
    activeCall.projectId,
  ]);
  const personal =
    !ended &&
    direction === "inbound" &&
    !activeCall.preview &&
    !conflict &&
    activeCall.contactFound &&
    card?.project === activeCall.projectId
      ? card?.personal
      : undefined;
  const isInbound = activeCall.direction === "inbound";
  const isRinging =
    activeCall.status === "created" ||
    activeCall.status === "ringing" ||
    activeCall.status === "in-progress";
  const displayNumber = isInbound
    ? activeCall.callerNumber
    : activeCall.destinationNumber;
  const projectLink = buildProjectLink(activeCall, displayNumber);
  const callStatusText = isRinging
    ? isInbound
      ? "Inkomend gesprek..."
      : "Uitgaand gesprek..."
    : activeCall.reason === "completed" || activeCall.reason === "answered"
      ? "Gesprek beëindigd"
      : isInbound
        ? "Gemist gesprek"
        : "Niet opgenomen";

  return (
    <div>
      <div
        className={`overflow-hidden rounded-xl shadow-2xl border ${
          isRinging ? "border-primary/30 bg-white" : "border-gray-200 bg-white"
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between px-4 py-3 ${
            isInbound ? "bg-primary" : "bg-gray-700"
          } text-white`}
        >
          <div className="flex items-center gap-2">
            {isInbound ? (
              <PhoneArrowDownLeftIcon className="h-5 w-5" />
            ) : (
              <PhoneArrowUpRightIcon className="h-5 w-5" />
            )}
            <span className="text-sm font-medium">{callStatusText}</span>
          </div>
          <button
            onClick={dismissCall}
            className="rounded-full p-1 transition-colors hover:bg-white/20"
          >
            <XMarkIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4">
          {/* Telefoonnummer */}
          <p className="text-lg font-semibold text-gray-900">
            {(!conflict && activeCall.callerName) || displayNumber}
          </p>
          {!conflict && activeCall.callerName && (
            <p className="text-sm text-gray-500">{displayNumber}</p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-500">
            <div className="flex items-center gap-1.5">
              <ClockIcon className="h-3.5 w-3.5" />
              {formatCallTime(activeCall.timestamp)}
            </div>
            {activeCall.destinationUser && (
              <div
                className="truncate text-right"
                title={activeCall.destinationUser}
              >
                {activeCall.destinationUser}
              </div>
            )}
          </div>

          {activeCall.id &&
            callbackSource({ ...activeCall, id: activeCall.id }) && (
              <button
                type="button"
                className="mt-3 w-full rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-dark"
                onClick={() => {
                  if (activeCall.id)
                    setCallback({
                      ...activeCall,
                      id: activeCall.id,
                      contactName: conflict ? null : activeCall.contactName,
                    });
                }}
              >
                Terugbelverzoek
              </button>
            )}

          {isInbound && !ended && <Doorgave suggested={conflict||activeCall.preview?undefined:card?.meetings}/>}
          {!ended && lines.length > 0 && (
            <div
              aria-live="polite"
              className="mt-3 space-y-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-800"
            >
              <p className="text-xs font-semibold text-slate-600">
                Bij dit nummer
              </p>
              {lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
          {!ended &&
            isInbound &&
            !activeCall.preview &&
            !conflict &&
            activeCall.contactFound &&
            card?.contactId &&
            card.hasContext && (
              <LastConversation
                key={callId + ":" + card.contactId}
                callId={callId}
                contact={card.contactId}
              />
            )}
          {personal && (
            <section
              aria-label="Vorig gesprek"
              className="mt-3 rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-950"
            >
              <p className="mb-1 text-xs font-semibold">
                Gesprek van{" "}
                {new Date(personal.when).toLocaleDateString("nl-NL", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "Europe/Amsterdam",
                })}{" "}
                · Codex
              </p>
              <p>{personal.gist}</p>
              {personal.tip && (
                <div className="mt-2 border-t border-emerald-200 pt-2">
                  <p className="text-xs font-semibold">
                    Gesprekstip t/m {personal.until}
                  </p>
                  <p>{personal.tip}</p>
                </div>
              )}
            </section>
          )}
          {/* Contact info */}
          {conflict ? null : activeCall.preview ? (
            <p className="mt-2 text-xs text-gray-500">
              Contact wordt gecontroleerd…
            </p>
          ) : activeCall.contactFound ? (
            <div className="mt-3 rounded-lg bg-green-50 p-3">
              <div className="flex items-center gap-2">
                <UserIcon className="h-4 w-4 text-green-600" />
                <span className="text-sm font-medium text-green-800">
                  {activeCall.contactName}
                </span>
              </div>
              {activeCall.mauticContactId && (
                <a
                  href={`${process.env.NEXT_PUBLIC_MAUTIC_URL || "https://connect.devreemakelaardij.nl"}/s/contacts/view/${activeCall.mauticContactId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Bekijk in Mautic →
                </a>
              )}
            </div>
          ) : (
            <div className="mt-3 rounded-lg bg-amber-50 p-3">
              <div className="flex items-center gap-2">
                <UserPlusIcon className="h-4 w-4 text-amber-600" />
                <span className="text-sm text-amber-800">Onbekend contact</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={`/telefonie?nieuw=${encodeURIComponent(displayNumber)}&gesprek=${encodeURIComponent(activeCall.id||"")}`}
                  className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-200"
                >
                  <UserPlusIcon className="h-3 w-3" />
                  Contact aanmaken
                </a>
                <a
                  href={`/telefonie?search=${encodeURIComponent(displayNumber)}`}
                  className="inline-flex items-center rounded-md px-2 py-1 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100"
                >
                  Later oppakken
                </a>
              </div>
            </div>
          )}

          {!conflict && activeCall.projectId && activeCall.projectName && (
            <div className="mt-3 rounded-lg bg-gray-50 p-3">
              <a
                href={`/projecten/${activeCall.projectId}`}
                className="flex items-center gap-2 text-sm font-medium text-gray-800 transition-colors hover:text-primary"
              >
                <FolderIcon className="h-4 w-4 text-gray-500" />
                <span className="min-w-0 flex-1 truncate">
                  {activeCall.projectName}
                </span>
                <span className="text-xs font-normal text-gray-500">
                  Project
                </span>
              </a>
              {activeCall.id && (
                <a
                  href={projectLink}
                  className="mt-2 inline-flex text-xs font-medium text-primary hover:underline"
                >
                  Ander project kiezen
                </a>
              )}
            </div>
          )}

          {!conflict && !activeCall.projectId && activeCall.id && (
            <a
              href={projectLink}
              className="mt-3 flex items-center gap-2 rounded-lg bg-gray-50 p-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 hover:text-primary"
            >
              <FolderIcon className="h-4 w-4 text-gray-500" />
              Project kiezen
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

type Detail = { next: string; check: string; wish: string; when: string };
function LastConversation({
  callId,
  contact,
}: {
  callId: string;
  contact: number;
}) {
  const [state, setState] = useState<null | "busy" | "missing" | Detail>(null);
  async function show() {
    if (state) {
      setState(null);
      return;
    }
    setState("busy");
    try {
      const r = await fetch(
        "/api/calls/briefing?detail=1&callId=" + encodeURIComponent(callId),
        { cache: "no-store" },
      );
      const data = r.ok ? await r.json() : null;
      if (data?.contactId !== contact || !data.detail) throw Error();
      setState(data.detail);
    } catch {
      setState("missing");
    }
  }
  return (
    <div className="mt-2 text-sm text-slate-800">
      <button
        className="py-1 font-medium text-primary underline"
        type="button"
        onClick={show}
        disabled={state === "busy"}
        aria-expanded={!!state && state !== "busy"}
      >
        {state === "busy"
          ? "Ophalen…"
          : state
            ? "Details sluiten"
            : "Vorig gesprek bekijken"}
      </button>
      {state === "missing" && (
        <p role="status">
          Niet meer beschikbaar. Controleer de notitie in Telefonie.
        </p>
      )}
      {state && typeof state === "object" && (
        <div className="mt-1 space-y-2 border-l-2 border-primary pl-3">
          <p className="text-xs text-slate-600">
            Besproken op{" "}
            {new Date(state.when).toLocaleDateString("nl-NL", {
              day: "numeric",
              month: "long",
              timeZone: "Europe/Amsterdam",
            })}
            . Controleer of dit nog actueel is.
          </p>
          {state.wish && (
            <p>
              <strong>Woonwens</strong> — {state.wish}
            </p>
          )}
          {state.next && (
            <p>
              <strong>Vervolg toen</strong> — {state.next}
            </p>
          )}
          {state.check && (
            <p>
              <strong>Te controleren</strong> — {state.check}
            </p>
          )}
          {!state.next && !state.check && !state.wish && (
            <p>Geen apart vervolg genoemd.</p>
          )}
        </div>
      )}
    </div>
  );
}
