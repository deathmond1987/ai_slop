"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { markDropHandled } from "./drag-drop-state";

export const DRAG_MIME = "application/x-steam-calendar-game";

interface DragGamePayload {
  appid: number;
  name: string;
  headerImage?: string;
  releaseDate?: string;
}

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
  className,
  children,
}: {
  iso: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [over, setOver] = useState(false);
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
        if (!game || saving) return;
        e.preventDefault();
        markDropHandled(game.appid);
        // Dropped onto its own cell: the date is unchanged, so this is not a move.
        if (game.releaseDate === iso) return;
        setSaving(true);
        void fetch("/api/release-date", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...game, releaseDate: iso }),
        })
          .then((response) => {
            if (response.ok) router.refresh();
          })
          .finally(() => {
            if (mountedRef.current) setSaving(false);
          });
      }}
    >
      {children}
    </div>
  );
}
