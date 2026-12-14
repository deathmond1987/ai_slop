"use server";

import { redirect } from "next/navigation";
import {
  createCalendarFeedToken,
  getCalendarFeedToken,
  revokeCalendarFeedToken,
} from "@/lib/auth-store";
import { notifyBridgeRevocation, pushCalendarSnapshot } from "@/lib/calendar-bridge";
import { logDebug } from "@/lib/debug";
import { monthFromFormData, sideFromFormData, viewFromFormData } from "@/lib/display-mode";
import { requireSteamSession } from "@/lib/session";

function redirectFeedLink(
  status: "created" | "revoked" | "create_failed",
  formData: FormData,
  openGoogle = false,
): never {
  const params = new URLSearchParams({ feed: status });
  const month = monthFromFormData(formData);
  if (month) params.set("month", month);
  params.set("view", viewFromFormData(formData));
  const side = sideFromFormData(formData);
  if (side) params.set("side", side);
  if (openGoogle) params.set("openGoogle", "1");
  redirect(`/calendar?${params.toString()}`);
}

export async function createCalendarFeedLink(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("calendarFeed.create.session_missing");
    redirect("/auth/login");
  }

  const token = await createCalendarFeedToken(session.steamId);
  if (!token) {
    logDebug("calendarFeed.create.token_failed");
    redirectFeedLink("create_failed", formData);
  }

  const push = await pushCalendarSnapshot(session.steamId, { force: true });
  logDebug("calendarFeed.create.done", { bridgePushed: push.pushed, bridgeReason: push.reason });
  redirectFeedLink("created", formData, true);
}

export async function revokeCalendarFeedLink(formData: FormData): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("calendarFeed.revoke.session_missing");
    redirect("/auth/login");
  }

  const existingToken = await getCalendarFeedToken(session.steamId);
  await revokeCalendarFeedToken(session.steamId);
  if (existingToken) {
    const notified = await notifyBridgeRevocation(session.steamId, existingToken);
    logDebug("calendarFeed.revoke.done", { bridgeNotified: notified });
  } else {
    logDebug("calendarFeed.revoke.done");
  }
  redirectFeedLink("revoked", formData);
}
