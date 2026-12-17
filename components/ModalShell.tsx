"use client";

import { type ReactNode } from "react";
import { ModalOverlay } from "./ModalOverlay";

export function ModalShell({
  title,
  titleId,
  closeLabel,
  headerRight,
  children,
  subtitle = null,
  contentClassName = "wishlist-modal-cards mt-3",
  panelClassName,
  onClose,
}: {
  title: string;
  titleId: string;
  closeLabel?: string;
  headerRight?: ReactNode;
  children: ReactNode;
  subtitle?: ReactNode;
  contentClassName?: string;
  panelClassName?: string;
  onClose: () => void;
}) {
  return (
    <ModalOverlay
      onClose={onClose}
      overlayClassName="fixed inset-0 z-50 bg-black/60 outline-none"
      ariaLabelledBy={titleId}
    >
      <div
        className={[
          "wishlist-modal-panel fixed left-1/2 top-1/2 w-[min(38rem,calc(100vw-2rem))] max-h-[80vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-zinc-300 bg-white p-4 shadow-2xl outline-none dark:border-zinc-700 dark:bg-zinc-900",
          panelClassName,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id={titleId} className="text-base font-semibold leading-tight">
              {title}
            </h2>
            {subtitle ? <div className="mt-0.5 text-xs opacity-70">{subtitle}</div> : null}
          </div>
          {headerRight ??
            (closeLabel ? (
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {closeLabel}
              </button>
            ) : null)}
        </div>

        <div className={contentClassName}>{children}</div>
      </div>
    </ModalOverlay>
  );
}