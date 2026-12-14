// Smoke-обход всего приложения на живом next dev: страницы и API должны отвечать
// ожидаемо (не 5xx, редиректы, ключевые маркеры) и до, и после логина.
// Каркас сервера/сидирования повторяет tests/auth-render.test.mjs, но без
// OpenID-флоу: сессия подставляется напрямую cookie-й sessionToken.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { pathToFileURL } from "node:url";

const projectRoot = path.resolve(import.meta.dirname, "..");
const resolverPath = path.join(projectRoot, "tests", "ts-extension-resolver.mjs");
register(pathToFileURL(resolverPath).href, import.meta.url);

const steamId = "10000000000000002";
const gameName = "Smoke Test Game";
const gameAppid = 424243;
const SESSION_COOKIE = "steam_calendar_session";
const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-smoke-"));
const dbPath = path.join(tempDir, "smoke.sqlite");
const testEncryptionKey = "0".repeat(64);

process.env.DB_SQLITE_PATH = dbPath;
process.env.DB_ENCRYPTION_KEY = testEncryptionKey;
process.env.TZ = "UTC";
delete process.env.STEAM_OPENID_VERIFY_URL;
delete process.env.STEAM_OPENID_FAMILY;
delete process.env.STEAM_OPENID_TIMEOUT_MS;
delete process.env.STEAM_OPENID_VERIFY_ATTEMPTS;
delete process.env.STEAM_API_KEY;
delete process.env.AUTH_BASE_URL;
delete process.env.COOKIE_SECURE;
delete process.env.SESSION_PASSWORD;

const { createDbSession, destroyDbSession, saveUserSettings } = await import("../lib/auth-store.ts");
const { todayISO } = await import("../lib/calendar.ts");
const { cacheSet } = await import("../lib/cache-store.ts");
const {
  upcomingCacheKey,
  wrapUpcomingCacheEntry,
  UPCOMING_STALE_HARD_TTL_MS,
} = await import("../lib/aggregate-cache.ts");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to reserve a local port")));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForNextDev(child, origin, capturedOutput, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next dev exited with code ${child.exitCode}\n${capturedOutput}`);
    }

    try {
      const response = await fetch(`${origin}/`, {
        redirect: "manual",
        signal: AbortSignal.timeout(3000),
      });
      await response.body?.cancel?.();
      if (response.status >= 200 && response.status < 400) return;
    } catch {
      await sleep(500);
    }
  }

  throw new Error(`Next dev did not become ready in time\n${capturedOutput}`);
}

async function cancelBody(response) {
  try {
    await response.body?.cancel?.();
  } catch {
    // ignore response body cleanup errors
  }
}

function cookieHeader(cookieMap) {
  return [...cookieMap.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function fetchManual(url, cookieMap, { timeoutMs = 60000, method = "GET", body, headers = {} } = {}) {
  const requestHeaders = { accept: "text/html, application/json;q=0.9, */*;q=0.8", ...headers };
  if (cookieMap?.size > 0) requestHeaders.cookie = cookieHeader(cookieMap);
  return fetch(url, {
    method,
    redirect: "manual",
    headers: requestHeaders,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function parseSetCookie(raw) {
  const cookiePart = String(raw).split(";")[0];
  const eq = cookiePart.indexOf("=");
  if (eq < 1) return null;
  const name = cookiePart.slice(0, eq).trim();
  const value = cookiePart.slice(eq + 1).trim();
  if (!name) return null;
  return { name, value };
}

function setCookiesFromResponse(response, cookieMap) {
  const rawCookies = [];
  if (typeof response.headers.getSetCookie === "function") {
    try {
      rawCookies.push(...response.headers.getSetCookie());
    } catch {
      // ignore getSetCookie errors
    }
  }
  if (rawCookies.length === 0) {
    const single = response.headers.get("set-cookie");
    if (single) rawCookies.push(single);
  }

  for (const raw of rawCookies) {
    const parsed = parseSetCookie(raw);
    if (parsed) cookieMap.set(parsed.name, parsed.value);
  }
}

function textSnippet(text, max = 500) {
  return String(text).replace(/\s+/g, " ").trim().slice(0, max);
}

const failures = [];
let checks = 0;

function recordFailure(label, message) {
  failures.push(`${label} — ${message}`);
  console.error(`FAIL ${label}: ${message}`);
}

function statusMatches(response, expected) {
  if (expected === undefined) return true;
  if (Array.isArray(expected)) return expected.some((item) => statusMatches(response, item));
  if (expected === "3xx") return response.status >= 300 && response.status < 400;
  if (typeof expected === "string" && expected.startsWith("<")) {
    return response.status < Number(expected.slice(1));
  }
  return response.status === expected;
}

function jsonMatches(body, expected) {
  if (expected === true) return true;
  if (typeof expected === "function") return Boolean(expected(body));
  if (expected && typeof expected === "object") {
    return Object.entries(expected).every(([key, value]) => body?.[key] === value);
  }
  return false;
}

async function probe(label, origin, targetPath, opts, expected) {
  checks += 1;
  let response;
  try {
    response = await fetchManual(`${origin}${targetPath}`, opts.cookies, {
      method: opts.method ?? "GET",
      body: opts.body,
      headers: opts.headers,
    });
  } catch (error) {
    recordFailure(label, `request error: ${error?.message ?? String(error)}`);
    return;
  }

  try {
    if (!statusMatches(response, expected.status)) {
      const body = await response.text().catch(() => "");
      recordFailure(
        label,
        `expected status ${JSON.stringify(expected.status)}, got ${response.status}\nresponse body: ${textSnippet(body)}`
      );
      return;
    }

    if (expected.redirectTo || expected.redirectToPrefix) {
      const needle = expected.redirectToPrefix ?? expected.redirectTo;
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          recordFailure(label, `expected a redirect but got no location header`);
          return;
        }
        if (expected.redirectTo) {
          const redirectUrl = new URL(location, origin);
          if (redirectUrl.pathname !== expected.redirectTo) {
            recordFailure(label, `redirected to ${location}, expected pathname ${expected.redirectTo}`);
            return;
          }
        }
        if (expected.redirectToPrefix && !location.startsWith(expected.redirectToPrefix)) {
          recordFailure(label, `redirected to ${location}, expected prefix ${expected.redirectToPrefix}`);
          return;
        }
      } else if (response.status === 200 && expected.allowEmbeddedRedirect) {
        // Страницы со Suspense-стримингом отдают redirect() как 200 с клиентским
        // редиректом в RSC-полёте; проверяем, что редирект встроен и данных нет.
        const body = await response.text();
        if (!body.includes("NEXT_REDIRECT") || !body.includes(needle)) {
          recordFailure(label, `expected an embedded redirect to ${needle} in the 200 body, got none\nsnippet: ${textSnippet(body)}`);
          return;
        }
        for (const forbidden of expected.notContains ?? []) {
          if (body.includes(forbidden)) {
            recordFailure(label, `unauthenticated body leaks ${JSON.stringify(forbidden)}`);
            return;
          }
        }
        return;
      } else {
        recordFailure(label, `expected a redirect but got status ${response.status} with no location header`);
        return;
      }
    }

    if (expected.contentType) {
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes(expected.contentType)) {
        recordFailure(label, `expected content-type containing ${expected.contentType}, got ${contentType || "(none)"}`);
        return;
      }
    }

    if (expected.contains || expected.notContains || expected.json !== undefined) {
      const body = await response.text();
      if (expected.contains) {
        for (const needle of expected.contains) {
          if (!body.includes(needle)) {
            recordFailure(label, `response body does not contain ${JSON.stringify(needle)}\nsnippet: ${textSnippet(body)}`);
            return;
          }
        }
      }
      if (expected.notContains) {
        for (const needle of expected.notContains) {
          if (body.includes(needle)) {
            recordFailure(label, `response body unexpectedly contains ${JSON.stringify(needle)}`);
            return;
          }
        }
      }
      if (expected.json !== undefined) {
        let parsed = null;
        try {
          parsed = JSON.parse(body);
        } catch {
          recordFailure(label, `expected a JSON body, got: ${textSnippet(body)}`);
          return;
        }
        if (!jsonMatches(parsed, expected.json)) {
          recordFailure(label, `JSON body mismatch, expected ${JSON.stringify(expected.json ?? true)}, got ${textSnippet(body)}`);
          return;
        }
      }
      return;
    }

    await cancelBody(response);
  } catch (error) {
    recordFailure(label, `probe error: ${error?.message ?? String(error)}`);
  }
}

function jsonBody(payload) {
  return {
    method: "POST",
    body: JSON.stringify(payload),
    headers: { "content-type": "application/json" },
  };
}

function formBody(params) {
  return {
    method: "POST",
    body: new URLSearchParams(params).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  };
}

async function sweepUnauthenticated(origin) {
  await probe("unauth GET /api/health", origin, "/api/health", {}, { status: 200, json: { ok: true } });
  await probe("unauth GET /", origin, "/", {}, { status: 200, contains: ["onboarding-page"] });
  await probe("unauth GET /calendar", origin, "/calendar", {}, {
    status: [200, "3xx"],
    redirectTo: "/auth/login",
    allowEmbeddedRedirect: true,
    notContains: [gameName, "calendar-game-card"],
  });
  await probe("unauth GET /settings", origin, "/settings", {}, { status: "3xx", redirectTo: "/auth/login" });
  await probe("unauth GET /calendar/ics", origin, "/calendar/ics", {}, { status: "3xx", redirectTo: "/auth/login" });
  await probe("unauth GET /api/history", origin, "/api/history", {}, { status: 401 });
  await probe("unauth GET /api/account-stats", origin, "/api/account-stats", {}, { status: 401 });
  await probe("unauth GET /api/wishlist-total", origin, "/api/wishlist-total", {}, { status: 401 });
  await probe("unauth GET /api/early-access", origin, "/api/early-access", {}, { status: 200, json: true });
  await probe("unauth GET /api/release-date", origin, "/api/release-date", {}, { status: 401, json: { ok: false, error: "signed_out" } });
  await probe(
    "unauth POST /api/release-date",
    origin,
    "/api/release-date",
    jsonBody({ appid: gameAppid, releaseDate: "2026-06-01" }),
    { status: 401 }
  );
  await probe(
    "unauth DELETE /api/release-date",
    origin,
    "/api/release-date",
    { method: "DELETE", body: JSON.stringify({ appid: gameAppid }), headers: { "content-type": "application/json" } },
    { status: 401 }
  );
  await probe("unauth GET /api/home", origin, "/api/home", {}, { status: 401, json: { error: "missing_bearer_token" } });
  await probe(
    "unauth GET /api/home invalid bearer",
    origin,
    "/api/home",
    { headers: { authorization: "Bearer smoke-invalid-token" } },
    { status: 401, json: { error: "invalid_token" } }
  );
  await probe("unauth GET /auth/error", origin, "/auth/error?reason=bad_state", {}, { status: 200, contains: ["bad_state"] });
  await probe(
    "unauth GET /auth/login",
    origin,
    "/auth/login",
    {},
    { status: "3xx", redirectToPrefix: "https://steamcommunity.com/openid/login?" }
  );
  await probe(
    "unauth GET /api/debug/download-params",
    origin,
    "/api/debug/download-params",
    {},
    { status: 401, json: { ok: false, reason: "unauthorized" } }
  );
  await probe("unauth POST /theme json", origin, "/theme", jsonBody({ theme: "dark" }), { status: 400, json: { error: "invalid_form" } });
  await probe(
    "unauth POST /auth/tz-offset json",
    origin,
    "/auth/tz-offset",
    jsonBody({ tzOffset: "0" }),
    { status: 400, json: { error: "invalid_form" } }
  );
  await probe(
    "unauth POST /auth/calendar-bg json",
    origin,
    "/auth/calendar-bg",
    jsonBody({ enabled: "0" }),
    { status: 400, json: { error: "invalid_form" } }
  );
}

async function sweepAuthenticated(origin, cookies, currentMonth, today) {
  await probe("auth GET /", origin, "/", { cookies }, { status: "3xx", redirectTo: "/calendar" });
  await probe("auth GET /calendar", origin, "/calendar", { cookies }, { status: 200, contains: [gameName, "calendar-game-card"] });
  await probe("auth GET /calendar?view=list", origin, "/calendar?view=list", { cookies }, { status: 200 });
  await probe("auth GET /calendar?view=history", origin, "/calendar?view=history", { cookies }, { status: 200 });
  await probe(
    "auth GET /calendar?side=early-access",
    origin,
    "/calendar?side=early-access",
    { cookies },
    { status: 200 }
  );
  await probe(
    `auth GET /calendar?month=${currentMonth}`,
    origin,
    `/calendar?month=${currentMonth}`,
    { cookies },
    { status: 200, contains: [gameName] }
  );
  await probe("auth GET /settings", origin, "/settings", { cookies }, { status: 200, contains: ["settings-page"] });
  await probe(
    "auth GET /calendar/ics",
    origin,
    "/calendar/ics",
    { cookies },
    { status: 200, contentType: "text/calendar", contains: ["BEGIN:VCALENDAR"] }
  );
  await probe("auth GET /api/history", origin, "/api/history", { cookies }, { status: 200, json: true });
  await probe("auth GET /api/account-stats", origin, "/api/account-stats", { cookies }, { status: "<500", json: true });
  await probe("auth GET /api/wishlist-total", origin, "/api/wishlist-total", { cookies }, { status: "<500", json: true });
  await probe("auth GET /api/early-access", origin, "/api/early-access", { cookies }, { status: 200, json: true });
  await probe(
    "auth GET /api/release-date",
    origin,
    "/api/release-date",
    { cookies },
    { status: 200, json: (body) => body?.ok === true && Array.isArray(body?.entries) }
  );
  await probe(
    "auth POST /api/release-date",
    origin,
    "/api/release-date",
    { cookies, ...jsonBody({ appid: gameAppid, releaseDate: today, name: gameName }) },
    { status: 200, json: { ok: true } }
  );
  await probe(
    "auth GET /api/release-date after post",
    origin,
    "/api/release-date",
    { cookies },
    { status: 200, json: (body) => Array.isArray(body?.entries) && body.entries.some((entry) => Number(entry.appid) === gameAppid) }
  );
  await probe(
    "auth DELETE /api/release-date",
    origin,
    "/api/release-date",
    { cookies, method: "DELETE", body: JSON.stringify({ appid: gameAppid }), headers: { "content-type": "application/json" } },
    { status: 200, json: { ok: true } }
  );
  await probe("auth POST /theme form", origin, "/theme", { cookies, ...formBody({ theme: "dark" }) }, { status: "3xx" });
  await probe(
    "auth POST /auth/tz-offset form",
    origin,
    "/auth/tz-offset",
    { cookies, ...formBody({ tzOffset: "0" }) },
    { status: "3xx" }
  );
  await probe(
    "auth POST /auth/calendar-bg form",
    origin,
    "/auth/calendar-bg",
    { cookies, ...formBody({ enabled: "0" }) },
    { status: "3xx" }
  );
  await probe("auth POST /auth/logout", origin, "/auth/logout", { cookies, method: "POST" }, { status: "3xx" });
  await probe(
    "logged-out GET /calendar",
    origin,
    "/calendar",
    { cookies },
    {
      status: [200, "3xx"],
      redirectTo: "/auth/login",
      allowEmbeddedRedirect: true,
      notContains: [gameName, "calendar-game-card"],
    }
  );
}

async function main() {
  const today = todayISO();
  const currentMonth = today.slice(0, 7);

  const savedSettings = await saveUserSettings(steamId, {});
  if (!savedSettings) throw new Error("Failed to seed test user settings");

  const key = upcomingCacheKey({ steamId, apiKey: undefined, storeCc: undefined }, today);
  await cacheSet(
    key,
    wrapUpcomingCacheEntry(
      {
        games: [
          {
            appid: gameAppid,
            name: gameName,
            sources: ["wishlist"],
            releaseDate: today,
            dateSource: "steam",
            steamUrl: `https://store.steampowered.com/app/${gameAppid}/`,
          },
        ],
        warnings: [],
        libraryAvailable: true,
        wishlistPrivate: false,
        wishlistPartial: false,
        wishlistShown: 1,
      },
      10 * 60 * 1000
    ),
    UPCOMING_STALE_HARD_TTL_MS
  );

  const sessionToken = await createDbSession({
    steamId,
    displayName: "Smoke Test User",
    avatar: "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/avatars/test/test.jpg",
  });
  if (!sessionToken) throw new Error("Failed to create test DB session");

  const nextPort = await getAvailablePort();
  const nextOrigin = `http://127.0.0.1:${nextPort}`;
  const nextEnv = { ...process.env };
  delete nextEnv.STEAM_API_KEY;
  delete nextEnv.SESSION_PASSWORD;
  nextEnv.NODE_ENV = "development";
  nextEnv.TZ = "UTC";
  nextEnv.AUTH_BASE_URL = nextOrigin;
  nextEnv.COOKIE_SECURE = "false";
  nextEnv.DB_SQLITE_PATH = dbPath;
  nextEnv.DB_ENCRYPTION_KEY = testEncryptionKey;
  nextEnv.DOWNLOAD_PARAMS_DEBUG = "1";
  nextEnv.NEXT_TELEMETRY_DISABLED = "1";
  nextEnv.NO_COLOR = "1";

  let nextOutput = "";
  const child = spawn(
    process.execPath,
    [
      path.join(projectRoot, "node_modules", "next", "dist", "bin", "next"),
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(nextPort),
    ],
    {
      cwd: projectRoot,
      env: nextEnv,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  child.stdout?.on("data", (chunk) => {
    nextOutput += chunk.toString();
  });
  child.stderr?.on("data", (chunk) => {
    nextOutput += chunk.toString();
  });

  try {
    await waitForNextDev(child, nextOrigin, nextOutput);

    await sweepUnauthenticated(nextOrigin);

    const cookies = new Map([[SESSION_COOKIE, sessionToken]]);
    await sweepAuthenticated(nextOrigin, cookies, currentMonth, today);

    if (failures.length > 0) {
      console.error(`\nSmoke render test FAILED: ${failures.length} of ${checks} checks`);
      for (const failure of failures) console.error(`- ${failure}`);
      console.error(`\nnext dev log tail:\n${nextOutput.slice(-4000)}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Smoke render test passed: ${checks} checks across unauthenticated and authenticated sweeps.`);
  } finally {
    if (child.exitCode === null && child.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore cleanup failure
        }
      }
    }
    await destroyDbSession(sessionToken).catch(() => {});
    rmSync(tempDir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
}