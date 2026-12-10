"use server";

import { redirect } from "next/navigation";
import { createHomepageApiToken, revokeHomepageApiToken } from "@/lib/auth-store";
import { logDebug } from "@/lib/debug";
import { requireSteamSession } from "@/lib/session";

export async function createHomepageToken(): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("homepageToken.create.session_missing");
    redirect("/auth/login");
  }

  const token = await createHomepageApiToken(session.steamId);
  logDebug("homepageToken.create.done", { created: Boolean(token) });
  redirect(
    `/settings?saved=${encodeURIComponent(token ? "homepage-token-created" : "homepage-token-failed")}`,
  );
}

export async function revokeHomepageToken(): Promise<void> {
  const session = await requireSteamSession();
  if (!session) {
    logDebug("homepageToken.revoke.session_missing");
    redirect("/auth/login");
  }

  await revokeHomepageApiToken(session.steamId);
  logDebug("homepageToken.revoke.done");
  redirect(`/settings?saved=${encodeURIComponent("homepage-token-revoked")}`);
}