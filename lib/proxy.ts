import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { ProxyAgent, Socks5ProxyAgent, type Dispatcher } from "undici";
import { logDebug, sanitizeDebugError } from "./debug";
import { LruMap } from "./lru-map";
import { processSingleton } from "./process-singleton";

export type ProxyScheme = "http" | "https" | "socks5" | "socks5h";

export interface ProxySettings {
  scheme: ProxyScheme;
  hostname: string;
  port: number;
  username?: string;
  password?: string;
}

const SUPPORTED_SCHEMES: readonly string[] = ["http", "https", "socks5", "socks5h"];

const DEFAULT_PORTS: Record<ProxyScheme, number> = {
  http: 80,
  https: 443,
  socks5: 1080,
  socks5h: 1080,
};

const MAX_PROXY_URL_LENGTH = 2048;

interface ProxyContext {
  settings?: ProxySettings;
}

const proxyContext = processSingleton("proxy.context", () => new AsyncLocalStorage<ProxyContext>());
const PROXY_DISPATCHER_CACHE_CAP = 64;
const dispatcherCache = processSingleton("proxy.dispatchers", () =>
  new LruMap<string, Dispatcher>({
    cap: PROXY_DISPATCHER_CACHE_CAP,
    onEvict: (dispatcher) => {
      void dispatcher.close().catch(() => {});
    },
  })
);

export function normalizeProxyUrl(raw?: string | null): ProxySettings | undefined {
  if (!raw) return undefined;

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PROXY_URL_LENGTH) return undefined;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }

  const scheme = url.protocol.replace(":", "").toLowerCase();
  if (!SUPPORTED_SCHEMES.includes(scheme)) return undefined;

  const hostname = url.hostname;
  if (!hostname) return undefined;

  let port = url.port ? Number(url.port) : Number.NaN;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    port = DEFAULT_PORTS[scheme as ProxyScheme];
  }

  return {
    scheme: scheme as ProxyScheme,
    hostname,
    port,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
  };
}

export function proxySettingsToUrl(settings: ProxySettings): string {
  const credentials =
    settings.username !== undefined
      ? `${encodeURIComponent(settings.username)}:${encodeURIComponent(settings.password ?? "")}@`
      : "";
  return `${settings.scheme}://${credentials}${settings.hostname}:${settings.port}`;
}

export function composeProxyUrl(baseUrl: string, username: string, password: string): string {
  if (!username && !password) return baseUrl;
  const settings = normalizeProxyUrl(baseUrl);
  if (!settings) return baseUrl;
  return proxySettingsToUrl({ ...settings, username, password });
}

export async function runWithProxyContext<T>(
  proxyUrl: string | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const settings = normalizeProxyUrl(proxyUrl);
  if (settings) {
    logDebug("proxy.context.enabled", {
      scheme: settings.scheme,
      hostname: settings.hostname,
      port: settings.port,
    });
  }
  return proxyContext.run({ settings }, fn);
}

export function currentProxySettings(): ProxySettings | undefined {
  return proxyContext.getStore()?.settings;
}

export function dispatcherCacheKey(settings: ProxySettings): string {
  return createHash("sha256").update(proxySettingsToUrl(settings)).digest("hex");
}

function buildProxyDispatcher(settings: ProxySettings): Dispatcher {
  const uri = proxySettingsToUrl(settings);
  return settings.scheme === "socks5" || settings.scheme === "socks5h"
    ? new Socks5ProxyAgent(uri)
    : // proxyTunnel:false sends http:// targets as absolute-form requests
      // (widely supported); https:// targets still use CONNECT tunneling.
      new ProxyAgent({ uri, proxyTunnel: false });
}

let dispatcherBuilder: (settings: ProxySettings) => Dispatcher = buildProxyDispatcher;

// test-only seam: swaps the dispatcher builder so tests can force a build failure.
export function setProxyDispatcherBuilderForTests(
  builder?: ((settings: ProxySettings) => Dispatcher) | null
): void {
  dispatcherBuilder = builder ?? buildProxyDispatcher;
}

function getProxyDispatcher(settings: ProxySettings): Dispatcher {
  const key = dispatcherCacheKey(settings);
  const cached = dispatcherCache.get(key);
  if (cached) return cached;

  try {
    const dispatcher = dispatcherBuilder(settings);
    dispatcherCache.set(key, dispatcher);
    logDebug("proxy.dispatcher.built", { scheme: settings.scheme, hostname: settings.hostname });
    return dispatcher;
  } catch (error) {
    logDebug("proxy.dispatcher.build_failed", {
      scheme: settings.scheme,
      error: sanitizeDebugError(error),
    });
    throw new Error("proxy_dispatcher_unavailable", { cause: error });
  }
}

/**
 * fetch() with the current request's proxy dispatcher applied, when one is set.
 * Fail-closed: a configured proxy whose dispatcher cannot be built throws
 * instead of falling back to a direct fetch (the user's IP must not leak).
 */
export async function proxiedFetch(
  input: string | URL,
  init?: RequestInit
): Promise<Response> {
  const settings = currentProxySettings();
  if (!settings) return fetch(input, init);

  const dispatcher = getProxyDispatcher(settings);
  return fetch(input, { ...init, dispatcher } as RequestInit);
}