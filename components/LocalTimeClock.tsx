"use client";

import { useSyncExternalStore } from "react";
import { localTimeFromTs, type TzSpec } from "@/lib/release-time-core";
import { formatTzOffsetLabel } from "@/lib/tz-offset";
import { getReleaseNowSeconds, subscribeReleaseTime } from "./release-time-store";

const serverSnapshot = () => null;

function tzTitle(tz: TzSpec | null | undefined): string | undefined {
  if (!tz) return undefined;
  return tz.kind === "offset" ? formatTzOffsetLabel(tz.minutes) : tz.zone;
}

/** Header clock HH:MM:SS in the resolved time zone; hidden on the server. */
export function LocalTimeClock({
  tz,
  className,
}: {
  tz?: TzSpec | null;
  className?: string;
}) {
  const nowSeconds = useSyncExternalStore(
    subscribeReleaseTime,
    getReleaseNowSeconds,
    serverSnapshot
  );
  if (nowSeconds === null) return null;
  return (
    <span className={className} title={tzTitle(tz)}>
      {localTimeFromTs(nowSeconds, tz ?? null, true)}
    </span>
  );
}