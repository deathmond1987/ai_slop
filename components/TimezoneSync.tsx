"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { UI_TZ_COOKIE } from "@/lib/release-time-core";

const UI_TZ_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * Publishes the browser IANA time zone into the ui_tz cookie and refreshes the
 * route once, so server-rendered release times match the visitor's zone.
 */
export function TimezoneSync() {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    const match = document.cookie.match(/(?:^|; )ui_tz=([^;]*)/);
    const current = match ? decodeURIComponent(match[1]) : "";
    if (current === zone) return;
    document.cookie = `${UI_TZ_COOKIE}=${encodeURIComponent(zone)};path=/;max-age=${UI_TZ_MAX_AGE_SECONDS};samesite=lax`;
    router.refresh();
  }, [router]);
  return null;
}