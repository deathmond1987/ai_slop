"use client";

import { useSyncExternalStore } from "react";
import {
  countdownPartsFull,
  formatCountdownFull,
  type ReleaseCountdownCandidate,
  type TzSpec,
} from "@/lib/release-time-core";
import type { Lang } from "@/lib/types";
import { getReleaseNowSeconds, subscribeReleaseTime } from "./release-time-store";

const serverSnapshot = () => null;

/**
 * Header countdown to the nearest upcoming release with an exact date. Ticks
 * every second and rolls over to the next candidate once a release passes;
 * renders nothing on the server or when no future release is left.
 */
export function NextReleaseCountdown({
  candidates,
  tz,
  lang,
  className,
}: {
  candidates: readonly ReleaseCountdownCandidate[];
  tz?: TzSpec | null;
  lang: Lang;
  className?: string;
}) {
  const nowSeconds = useSyncExternalStore(
    subscribeReleaseTime,
    getReleaseNowSeconds,
    serverSnapshot
  );
  if (nowSeconds === null || candidates.length === 0) return null;
  const candidate = candidates.find((item) => item.targetTs > nowSeconds);
  if (!candidate) return null;
  const parts = countdownPartsFull(candidate.targetTs, nowSeconds * 1000, tz ?? null);
  if (!parts) return null;
  const text = `${candidate.approximate ? "~" : ""}${formatCountdownFull(parts, lang)}`;
  return (
    <span className={className} title={`${candidate.name} — ${candidate.releaseDate}`}>
      {text}
    </span>
  );
}