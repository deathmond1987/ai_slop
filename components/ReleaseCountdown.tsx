"use client";

import { useSyncExternalStore } from "react";
import { countdownParts, formatCountdown, formatCountdownCompact } from "@/lib/release-time-core";
import type { Lang } from "@/lib/types";
import { getReleaseNowSeconds, subscribeReleaseTime } from "./release-time-store";

const serverSnapshot = () => null;

/** Ticking release countdown; renders nothing on the server or past the release. */
export function ReleaseCountdown({
  releaseTs,
  lang,
  format = "clock",
  className,
}: {
  releaseTs?: number;
  lang?: Lang;
  format?: "clock" | "compact";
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
  const text =
    format === "compact" && lang ? formatCountdownCompact(parts, lang) : formatCountdown(parts);
  return <span className={className}>{text}</span>;
}