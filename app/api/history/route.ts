import { NextResponse } from "next/server";
import { getHistory } from "@/lib/history";
import { runWithProxyContext } from "@/lib/proxy";
import { getSteamSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const session = await getSteamSession();
  const result = await runWithProxyContext(session?.proxyUrl, () => getHistory(session));
  return NextResponse.json(result, { status: result.reason === "signed_out" ? 401 : 200 });
}
