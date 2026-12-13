"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { tFor } from "@/lib/i18n-core";
import type { Lang } from "@/lib/types";
import { postDroppedReleaseDate, type DragGamePayload } from "./day-drop-save";
import { markDropHandled } from "./drag-drop-state";

export const DRAG_MIME = "application/x-steam-calendar-game";
const DROP_ERROR_MS = 4_000;

export function readDragGame(dataTransfer: DataTransfer): DragGamePayload | null {
  const raw = dataTransfer.getData(DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DragGamePayload;
    return Number.isSafeInteger(parsed?.appid) && parsed.appid > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Drops an Early Access game onto a calendar day to set its release date. */
export function DayDropZone({
  iso,
  lang,
  className,
  children,
}: {
  iso: string;
  lang: Lang;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const t = tFor(lang);
  const [over, setOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dropError, setDropError] = useState(false);
  const mountedRef = useRef(true);
  const dropErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (dropErrorTimerRef.current) clearTimeout(dropErrorTimerRef.current);
    };
  }, []);

  const clearDropErrorTimer = () => {
    if (dropErrorTimerRef.current) {
      clearTimeout(dropErrorTimerRef.current);
      dropErrorTimerRef.current = null;
    }
  };

  const showDropError = () => {
    setDropError(true);
    clearDropErrorTimer();
    dropErrorTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setDropError(false);
    }, DROP_ERROR_MS);
  };

  return (
    <div
      className={[className, over ? "is-drop-target" : "", saving ? "is-drop-saving" : ""]
        .filter(Boolean)
        .join(" ")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setOver(false);
      }}
      onDrop={(e) => {
        const game = readDragGame(e.dataTransfer);
        setOver(false);
        if (!game) return;
        e.preventDefault();
        markDropHandled(game.appid);
        // Dropped onto its own cell: the date is unchanged, so this is not a move.
        if (game.releaseDate === iso) return;
        clearDropErrorTimer();
        setDropError(false);
        setSaving(true);
        void postDroppedReleaseDate(game, iso)
          .then((ok) => {
            if (!mountedRef.current) return;
            if (ok) {
              router.refresh();
            } else {
              showDropError();
            }
          })
          .finally(() => {
            if (mountedRef.current) setSaving(false);
          });
      }}
    >
      {children}
      {dropError ? (
        <div
          role="alert"
          className="absolute inset-x-1 bottom-1 z-10 rounded bg-red-600 px-2 py-1 text-center text-xs text-white shadow"
        >
          {t("calendar.dropFailed")}
        </div>
      ) : null}
    </div>
  );
}