import { NextResponse } from "next/server";
import {
  getEarlyAccessSessionResult,
  getEarlyAccessSessionSnapshot,
} from "@/lib/early-access";
import { applyEarlyAccessBlacklist } from "@/lib/early-access-core";
import { loadEarlyAccessBlacklistSet } from "@/lib/early-access-blacklist";
import { runWithProxyContext } from "@/lib/proxy";
import { getSteamSession } from "@/lib/session";

export const dynamic = "force-dynamic";

function searchBoolean(value: string | null): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return ["1", "true", "yes", "on"].includes(normalized);
}

export async function GET(request: Request): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;
  const options = {
    refresh:
      searchBoolean(params.get("refresh")) || (params.get("k")?.includes("|refresh=1") ?? false),
  };
  const wait = searchBoolean(params.get("wait"));

  const session = await getSteamSession();
  const blacklisted = session?.steamId
    ? await loadEarlyAccessBlacklistSet(session.steamId)
    : new Set<number>();
  const result = await runWithProxyContext(session?.proxyUrl, () =>
    wait
      ? getEarlyAccessSessionResult(session, options)
      : getEarlyAccessSessionSnapshot(session, options)
  );
  return NextResponse.json(applyEarlyAccessBlacklist(result, blacklisted));
}