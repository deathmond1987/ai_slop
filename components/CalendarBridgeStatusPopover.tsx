"use client";

import { useRef, type ReactNode } from "react";
import { useDismiss } from "./use-dismiss";

export interface BridgeStatusPopoverInfo {
  domain?: string;
  domainLabel: string;
  connectionLabel: string;
  statusLabel: string;
  lastSyncLabel: string;
  lastSyncValue: string;
  googleSyncLabel?: string;
  googleSyncValue?: string;
}

export function CalendarBridgeStatusPopover({
  status,
  info,
  actions,
  notices,
  onClose,
}: {
  status: "online" | "offline";
  info: BridgeStatusPopoverInfo;
  actions?: ReactNode;
  notices?: ReactNode;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useDismiss(panelRef, onClose, "[data-bridge-status-toggle]");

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
          className={`h-[calc(0.5rem*var(--ui-scale))] w-[calc(0.5rem*var(--ui-scale))] shrink-0 rounded-full ${
            status === "online" ? "bg-green-500" : "bg-red-500"
          }`}
        />
        <span className="min-w-0 break-words">
          {info.connectionLabel}: {info.statusLabel}
        </span>
      </div>
      {info.domain ? (
        <div className="flex flex-wrap items-baseline gap-1.5">
          <span className="opacity-70">{info.domainLabel}:</span>
          <span className="min-w-0 break-all">{info.domain}</span>
        </div>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-1.5">
        <span className="opacity-70">{info.lastSyncLabel}:</span>
        <span className="min-w-0 break-words">{info.lastSyncValue}</span>
      </div>
      {info.googleSyncLabel && info.googleSyncValue ? (
        <div className="flex flex-wrap items-baseline gap-1.5">
          <span className="opacity-70">{info.googleSyncLabel}:</span>
          <span className="min-w-0 break-words">{info.googleSyncValue}</span>
        </div>
      ) : null}
      {actions ? (
        <div className="mt-1 border-t border-[var(--surface-border)] pt-2">
          {actions}
        </div>
      ) : null}
      {notices ? (
        <div className="mt-2 flex flex-col gap-1.5">{notices}</div>
      ) : null}
    </div>
  );
}