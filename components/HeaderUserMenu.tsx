"use client";

import { useCallback, useRef, useState } from "react";
import Image from "next/image";
import { proxyImageUrl } from "@/lib/image-url";
import { useDismiss } from "./use-dismiss";

export function HeaderUserMenu({
  avatar,
  displayName,
  steamUserLabel,
  logoutLabel,
}: {
  avatar?: string;
  displayName?: string;
  steamUserLabel: string;
  logoutLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(panelRef, close, "[data-header-user-toggle]");

  const name = displayName?.trim() ? displayName : steamUserLabel;

  return (
    <div className="relative">
      <button
        type="button"
        data-header-user-toggle
        aria-haspopup="dialog"
        aria-expanded={open}
        title={name}
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 text-xs opacity-70 hover:opacity-100"
      >
        {avatar ? (
          <Image
            src={proxyImageUrl(avatar)}
            alt=""
            width={22}
            height={22}
            unoptimized
            className="inline-block rounded-full border border-zinc-300 dark:border-zinc-700 object-cover"
          />
        ) : null}
        <span>{name}</span>
      </button>
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={logoutLabel}
          className="header-user-popover"
        >
          <form action="/auth/logout" method="post">
            <button
              type="submit"
              className="w-full rounded border border-zinc-300 dark:border-zinc-700 px-2 py-1 text-xs text-red-600 hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              {logoutLabel}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}