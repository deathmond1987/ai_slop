"use client";

import { useRef, type ReactNode } from "react";
import { useDismiss } from "./use-dismiss";

export function CalendarSubscriptionPopover({
  ariaLabel,
  onClose,
  children,
}: {
  ariaLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useDismiss(panelRef, onClose, "[data-subscription-trigger-group]");

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={ariaLabel}
      className="calendar-subscription-popover"
    >
      {children}
    </div>
  );
}