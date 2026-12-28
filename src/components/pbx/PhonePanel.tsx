"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

type Props = {
  initiallyOpen?: boolean;
  title: string;
  icon: ReactNode;
  children: ReactNode;
  count?: number;
  countLabel?: string;
  connected?: boolean;
  warning?: string;
  onExpand?: () => void;
  liveControls?: ReactNode;
  callers?: ReactNode;
  order: "order-1" | "order-2" | "order-3";
};

// Only hide the panel. The phone, its stream and the desk socket stay mounted.
export default function PhonePanel({
  initiallyOpen=false, title, icon, children, count, countLabel, connected, warning, onExpand, liveControls, callers, order,
}: Props) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const id = useId();
  const panel = useRef<HTMLElement>(null);

  function toggle() {
    if (expanded) {
      panel.current?.querySelectorAll("audio").forEach(audio => audio.pause());
    } else {
      onExpand?.();
    }
    setExpanded(!expanded);
  }

  return <>
    <button
      type="button" aria-expanded={expanded} aria-controls={id} title={count ? `${count} ${countLabel}` : title} onClick={toggle}
      className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-gray-300 bg-white px-1 py-2 text-xs @md:gap-1.5 @md:px-2 @md:text-sm font-medium text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-primary aria-expanded:border-primary aria-expanded:bg-emerald-50 aria-expanded:text-primary @2xl:px-3"
    >
      {icon}
      {title}
      {connected && <span className="size-2 rounded-full bg-emerald-600"><span className="sr-only">Verbonden</span></span>}
      {!!count && <span className="rounded-full bg-primary px-1.5 text-xs leading-5 text-white" aria-live="polite">
        {count}<span className="sr-only"> {countLabel}</span>
      </span>}
      <ChevronDownIcon className={`hidden size-3.5 text-gray-500 @md:block ${expanded ? "rotate-180" : ""}`} />
    </button>
    {!expanded && warning && <p role="alert" className="order-4 col-span-full basis-full rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{title} · {warning}</p>}
    <section ref={panel} aria-label={title} hidden={!expanded && !liveControls && !callers}
      className={`${order} col-span-full min-w-0 basis-full rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4`}>
      {liveControls}
      <div id={id} hidden={!expanded}>{children}</div>
      {callers}
    </section>
  </>;
}
