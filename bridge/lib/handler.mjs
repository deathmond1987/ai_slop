import { createHash } from "node:crypto";
import { isValidFeedToken, isValidIcs, parseGeneratedAt } from "./validation.mjs";

const DEFAULT_MAX_INGEST_BYTES = 5 * 1024 * 1024;

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow",
    ...extraHeaders,
  });
  res.end(payload);
}

function bearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== "string") return undefined;
  const match = header.match(/^Bearer\s+(\S{1,256})$/i);
  return match ? match[1] : undefined;
}

function clientIp(req) {
  const forwarded = req.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = forwarded.split(",")[0].trim();
    if (first && first.length <= 64) return first;
  }
  const socketAddress = req.socket?.remoteAddress;
  return typeof socketAddress === "string" && socketAddress ? socketAddress.slice(0, 64) : "unknown";
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number.parseInt(req.headers?.["content-length"] ?? "", 10);
    if (Number.isInteger(declared) && declared > maxBytes) {
      reject({ statusCode: 413, body: { ok: false, error: "payload_too_large" } });
      return;
    }
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on("data", (chunk) => {
      if (rejected) return;
      total += chunk.length;
      if (total > maxBytes) {
        rejected = true;
        reject({ statusCode: 413, body: { ok: false, error: "payload_too_large" } });
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!rejected) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (error) => {
      if (rejected) return;
      rejected = true;
      reject({ statusCode: 400, body: { ok: false, error: "bad_request" }, cause: error });
    });
  });
}

function ifNoneMatchMatches(headerValue, etag) {
  if (typeof headerValue !== "string") return false;
  return headerValue
    .split(",")
    .map((candidate) => candidate.trim().replace(/^W\//, ""))
    .some((candidate) => candidate === etag || candidate === "*");
}

function parseJsonBody(raw) {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isGoogleUserAgent(value) {
  if (typeof value !== "string") return false;
  return /google|feedfetcher/i.test(value);
}

export function createHandler(deps = {}) {
  const {
    store,
    keyMatcher,
    maxIngestBytes = DEFAULT_MAX_INGEST_BYTES,
    feedLimiter,
    ingestLimiter,
    version = "dev",
    now = () => Date.now(),
    log = () => {},
  } = deps;

  if (!store || !keyMatcher) {
    throw new Error("createHandler requires store and keyMatcher");
  }

  async function handleIngest(req, res) {
    const token = bearerToken(req);
    if (!token || !keyMatcher.matches(token)) {
      log("ingest.unauthorized", { ip: clientIp(req) });
      return sendJson(res, 401, { ok: false, error: "unauthorized" });
    }
    if (ingestLimiter && !ingestLimiter.check(clientIp(req)).allowed) {
      return sendJson(res, 429, { ok: false, error: "rate_limited" });
    }

    let raw;
    try {
      raw = await readBody(req, maxIngestBytes);
    } catch (error) {
      const status = error.statusCode ?? 400;
      const body = error.body ?? { ok: false, error: "bad_request" };
      sendJson(res, status, body, status === 413 ? { connection: "close" } : {});
      if (status === 413) res.on("finish", () => req.destroy?.());
      return;
    }

    const body = parseJsonBody(raw);
    if (!body) return sendJson(res, 400, { ok: false, error: "invalid_json" });

    const feedToken = body.token;
    if (!isValidFeedToken(feedToken)) {
      return sendJson(res, 400, { ok: false, error: "invalid_token" });
    }

    if (req.method === "DELETE") {
      const deleted = store.deleteFeed(hashToken(feedToken));
      log("ingest.delete", { deleted });
      return sendJson(res, 200, { ok: true, deleted });
    }

    const ics = body.ics;
    if (!isValidIcs(ics)) {
      return sendJson(res, 400, { ok: false, error: "invalid_ics" });
    }
    const generatedAt = parseGeneratedAt(body.generatedAt);
    store.upsertFeed(hashToken(feedToken), ics, generatedAt, now());
    log("ingest.upsert", {
      tokenHash: hashToken(feedToken).slice(0, 12),
      bytes: Buffer.byteLength(ics),
      generatedAt,
    });
    return sendJson(res, 200, { ok: true });
  }

  async function handleFeed(req, res, token) {
    if (feedLimiter && !feedLimiter.check(clientIp(req)).allowed) {
      return sendJson(res, 429, { ok: false, error: "rate_limited" });
    }
    if (!isValidFeedToken(token)) {
      return sendJson(res, 404, { ok: false, error: "not_found" });
    }
    const tokenHash = hashToken(token);
    const feed = store.getFeed(tokenHash);
    if (!feed) {
      return sendJson(res, 404, { ok: false, error: "not_found" });
    }
    const fetchedAt = now();
    store.markFeedFetched(tokenHash, fetchedAt);
    if (isGoogleUserAgent(req.headers?.["user-agent"])) {
      store.markGoogleFeedFetched(tokenHash, fetchedAt);
    }
    const icsBuffer = Buffer.from(feed.ics, "utf8");
    const etag = `"${hashToken(feed.ics)}"`;
    const headers = {
      "content-type": "text/calendar; charset=utf-8",
      "content-length": icsBuffer.length,
      "cache-control": "no-cache",
      etag,
      "last-modified": new Date(feed.updated_at).toUTCString(),
      "x-robots-tag": "noindex, nofollow",
    };
    if (ifNoneMatchMatches(req.headers?.["if-none-match"], etag)) {
      res.writeHead(304, { etag });
      return res.end();
    }
    res.writeHead(200, headers);
    return res.end(icsBuffer);
  }

  async function handleFeedStats(req, res, url) {
    const token = bearerToken(req);
    if (!token || !keyMatcher.matches(token)) {
      log("stats.unauthorized", { ip: clientIp(req) });
      return sendJson(res, 401, { ok: false, error: "unauthorized" });
    }
    if (ingestLimiter && !ingestLimiter.check(clientIp(req)).allowed) {
      return sendJson(res, 429, { ok: false, error: "rate_limited" });
    }
    const feedToken = url.searchParams.get("token") ?? "";
    if (!isValidFeedToken(feedToken)) {
      return sendJson(res, 400, { ok: false, error: "invalid_token" });
    }
    const tokenHash = hashToken(feedToken);
    const stats = store.getFeedStats(tokenHash);
    log("ingest.stats", { tokenHash: tokenHash.slice(0, 12), found: Boolean(stats) });
    if (!stats) {
      return sendJson(res, 200, { ok: true, found: false });
    }
    return sendJson(res, 200, {
      ok: true,
      found: true,
      lastFetchedAt: stats.last_fetched_at ?? null,
      lastGoogleFetchedAt: stats.last_google_fetched_at ?? null,
      updatedAt: stats.updated_at ?? null,
      generatedAt: stats.generated_at ?? null,
    });
  }

  return async function handle(req, res) {
    const startedAt = now();
    let pathname = "/";
    try {
      const url = new URL(req.url ?? "/", "http://bridge.internal");
      pathname = url.pathname;

      if (pathname === "/ingest/stats") {
        if (req.method === "GET") return await handleFeedStats(req, res, url);
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      }
      if (pathname === "/ingest") {
        if (req.method === "POST" || req.method === "DELETE") return await handleIngest(req, res);
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      }
      if ((req.method === "GET" || req.method === "HEAD") && pathname === "/healthz") {
        return sendJson(res, 200, {
          ok: true,
          version,
          feeds: store.countFeeds(),
          lastIngestAt: store.lastIngestAt(),
        });
      }
      if ((req.method === "GET" || req.method === "HEAD") && pathname.startsWith("/f/")) {
        let token = pathname.slice("/f/".length);
        try {
          token = decodeURIComponent(token);
        } catch {
          return sendJson(res, 404, { ok: false, error: "not_found" });
        }
        return await handleFeed(req, res, token);
      }
      return sendJson(res, 404, { ok: false, error: "not_found" });
    } catch (error) {
      log("handler.error", { method: req.method, path: pathname.replace(/\/f\/.*/, "/f/:token"), error: String(error?.message ?? error) });
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: "internal_error" });
      }
    } finally {
      log("request", {
        method: req.method,
        path: pathname.replace(/\/f\/.*/, "/f/:token"),
        status: res.statusCode,
        ms: now() - startedAt,
        ip: clientIp(req),
        ua: String(req.headers?.["user-agent"] ?? "").slice(0, 128),
      });
    }
  };
}