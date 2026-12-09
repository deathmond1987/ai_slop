"use client";

import { useEffect, useRef } from "react";

export interface BridgeStatusPopoverInfo {
  domain?: string;
  domainLabel: string;
  connectionLabel: string;
  statusLabel: string;
  lastSyncLabel: string;
  lastSyncValue: string;
}

export function CalendarBridgeStatusPopover({
  status,
  info,
  onClose,
}: {
  status: "online" | "offline";
  info: BridgeStatusPopoverInfo;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest("[data-bridge-status-toggle]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={info.connectionLabel}
      className="calendar-bridge-status-popover"
    >
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${
            status === "online" ? "bg-green-500" : "bg-red-500"
          }`}
        />
        <span>
          {info.connectionLabel}: {info.statusLabel}
        </span>
      </div>
      {info.domain ? (
        <div className="flex items-baseline gap-1.5">
          <span className="shrink-0 opacity-70">{info.domainLabel}:</span>
          <span className="break-all">{info.domain}</span>
        </div>
      ) : null}
      <div className="flex items-baseline gap-1.5">
        <span className="shrink-0 opacity-70">{info.lastSyncLabel}:</span>
        <span>{info.lastSyncValue}</span>
      </div>
    </div>
  );
}