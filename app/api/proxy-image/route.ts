import { NextResponse } from "next/server";
import { isAllowedImageUrl } from "@/lib/image-url";
import { proxiedFetch, runWithProxyContext } from "@/lib/proxy";
import { requireSteamSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 15_000;

export async function GET(request: Request) {
  const session = await requireSteamSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const target = new URL(request.url).searchParams.get("url");
  if (!target || !isAllowedImageUrl(target)) {
    return NextResponse.json({ error: "invalid_url" }, { status: 400 });
  }

  let current = target;
  for (let attempt = 0; attempt <= MAX_REDIRECTS; attempt += 1) {
    let response: Response;
    try {
      response = await runWithProxyContext(session.proxyUrl, () =>
        proxiedFetch(current, {
          redirect: "manual",
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          cache: "no-store",
        })
      );
    } catch {
      return NextResponse.json({ error: "fetch_failed" }, { status: 502 });
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      let next: string;
      try {
        next = location ? new URL(location, current).toString() : "";
      } catch {
        next = "";
      }
      if (!next || !isAllowedImageUrl(next)) {
        return NextResponse.json({ error: "invalid_redirect" }, { status: 502 });
      }
      current = next;
      continue;
    }

    if (!response.ok) {
      return NextResponse.json(
        { error: "upstream_error", status: response.status },
        { status: 502 }
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("image/")) {
      return NextResponse.json({ error: "not_an_image" }, { status: 502 });
    }

    const body = Buffer.from(await response.arrayBuffer());
    if (body.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "too_large" }, { status: 502 });
    }

    return new NextResponse(body, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=86400",
      },
    });
  }

  return NextResponse.json({ error: "too_many_redirects" }, { status: 502 });
}