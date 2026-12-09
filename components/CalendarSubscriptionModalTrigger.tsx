"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";
import {
  CalendarBridgeStatusPopover,
  type BridgeStatusPopoverInfo,
} from "@/components/CalendarBridgeStatusPopover";
import { ModalShell } from "@/components/ModalShell";

export function CalendarSubscriptionModalTrigger({
  label,
  title,
  closeLabel,
  initialOpen = false,
  clearHref,
  status,
  statusTitle,
  statusInfo,
  statusActions,
  children,
}: {
  label: string;
  title: string;
  closeLabel: string;
  initialOpen?: boolean;
  clearHref?: string;
  status?: "online" | "offline";
  statusTitle?: string;
  statusInfo?: BridgeStatusPopoverInfo;
  statusActions?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [statusOpen, setStatusOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    if (clearHref) router.replace(clearHref, { scroll: false });
  }, [clearHref, router]);
  const closeStatus = useCallback(() => setStatusOpen(false), []);

  const showStatus = Boolean(status && statusInfo);

  return (
    <>
      <div className="calendar-subscription-trigger-group">
        <button
          type="button"
          onClick={() => setOpen(true)}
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
            onClick={() => setStatusOpen((value) => !value)}
            title={statusTitle}
            aria-label={statusTitle ?? label}
            aria-haspopup="dialog"
            aria-expanded={statusOpen}
            className={`calendar-subscription-trigger-status calendar-subscription-trigger-status-${status}`}
          >
            <span aria-hidden="true" className="calendar-subscription-trigger-status-icon" />
          </button>
        ) : null}
        {showStatus && status && statusInfo && statusOpen ? (
          <CalendarBridgeStatusPopover
            status={status}
            info={statusInfo}
            actions={statusActions}
            onClose={closeStatus}
          />
        ) : null}
      </div>
      {open ? (
        <ModalShell
          title={title}
          titleId="calendar-subscription-title"
          closeLabel={closeLabel}
          contentClassName="mt-3 flex flex-col gap-2"
          onClose={close}
        >
          {children}
        </ModalShell>
      ) : null}
    </>
  );
}