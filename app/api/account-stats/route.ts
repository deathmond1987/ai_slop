import { NextResponse } from "next/server";
import { getAccountStats } from "@/lib/account-stats";
import { runWithProxyContext } from "@/lib/proxy";
import { getSteamSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const session = await getSteamSession();
  const stats = await runWithProxyContext(session?.proxyUrl, () => getAccountStats(session));
  return NextResponse.json(stats, { status: stats.ready ? 200 : 401 });
}
