"use client";

import { useSyncExternalStore } from "react";
import { countdownParts, formatCountdown } from "@/lib/release-time-core";
import { getReleaseNowSeconds, subscribeReleaseTime } from "./release-time-store";

const serverSnapshot = () => null;

/** Ticking DD:HH:MM countdown; renders nothing on the server or past the release. */
export function ReleaseCountdown({
  releaseTs,
  className,
}: {
  releaseTs?: number;
  className?: string;
}) {
  const nowSeconds = useSyncExternalStore(
    subscribeReleaseTime,
    getReleaseNowSeconds,
    serverSnapshot
  );
  if (typeof releaseTs !== "number" || nowSeconds === null) return null;
  const parts = countdownParts(releaseTs, nowSeconds * 1000);
  if (!parts) return null;
  return <span className={className}>{formatCountdown(parts)}</span>;
}