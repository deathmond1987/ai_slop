"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";
import {
  CalendarBridgeStatusPopover,
  type BridgeStatusPopoverInfo,
} from "@/components/CalendarBridgeStatusPopover";
import { CalendarSubscriptionPopover } from "@/components/CalendarSubscriptionPopover";

export function CalendarSubscriptionModalTrigger({
  label,
  initialOpen = false,
  clearHref,
  status,
  statusTitle,
  statusInfo,
  statusActions,
  statusNotices,
  statusInitialOpen = false,
  children,
}: {
  label: string;
  initialOpen?: boolean;
  clearHref?: string;
  status?: "online" | "offline";
  statusTitle?: string;
  statusInfo?: BridgeStatusPopoverInfo;
  statusActions?: ReactNode;
  statusNotices?: ReactNode;
  statusInitialOpen?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [statusOpen, setStatusOpen] = useState(Boolean(statusInitialOpen));
  const clearFlash = useCallback(() => {
    if (clearHref) router.replace(clearHref, { scroll: false });
  }, [clearHref, router]);
  const closeSubscription = useCallback(() => {
    setOpen(false);
    clearFlash();
  }, [clearFlash]);
  const closeStatus = useCallback(() => {
    setStatusOpen(false);
    clearFlash();
  }, [clearFlash]);

  const showStatus = Boolean(status && statusInfo);

  return (
    <div
      className="calendar-subscription-trigger-group"
      data-subscription-trigger-group
    >
      <button
        type="button"
        onClick={() => {
          setStatusOpen(false);
          setOpen((value) => !value);
        }}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="calendar-subscription-trigger-label"
      >
        {label}
      </button>
      {showStatus && status && statusInfo ? (
        <button
          type="button"
          data-bridge-status-toggle
          onClick={() => {
            setOpen(false);
            setStatusOpen((value) => !value);
          }}
          title={statusTitle}
          aria-label={statusTitle ?? label}
          aria-haspopup="dialog"
          aria-expanded={statusOpen}
          className={`calendar-subscription-trigger-status calendar-subscription-trigger-status-${status}`}
        >
          <span aria-hidden="true" className="calendar-subscription-trigger-status-icon" />
        </button>
      ) : null}
      {open ? (
        <CalendarSubscriptionPopover ariaLabel={label} onClose={closeSubscription}>
          {children}
        </CalendarSubscriptionPopover>
      ) : null}
      {showStatus && status && statusInfo && statusOpen ? (
        <CalendarBridgeStatusPopover
          status={status}
          info={statusInfo}
          actions={statusActions}
          notices={statusNotices}
          onClose={closeStatus}
        />
      ) : null}
    </div>
  );
}