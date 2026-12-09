import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const {
  normalizeProxyUrl,
  proxySettingsToUrl,
  runWithProxyContext,
  currentProxySettings,
} = await import("../lib/proxy.ts");

test("normalizeProxyUrl parses socks5 with credentials", () => {
  const settings = normalizeProxyUrl("socks5://user:pass@proxy.example:1080");
  assert.ok(settings);
  assert.equal(settings.scheme, "socks5");
  assert.equal(settings.hostname, "proxy.example");
  assert.equal(settings.port, 1080);
  assert.equal(settings.username, "user");
  assert.equal(settings.password, "pass");
});

test("normalizeProxyUrl decodes percent-encoded credentials", () => {
  const settings = normalizeProxyUrl("socks5h://us%40er:p%40ss@host:1080");
  assert.ok(settings);
  assert.equal(settings.username, "us@er");
  assert.equal(settings.password, "p@ss");
});

test("normalizeProxyUrl applies default ports", () => {
  assert.equal(normalizeProxyUrl("http://proxy.local")?.port, 80);
  assert.equal(normalizeProxyUrl("https://proxy.local")?.port, 443);
  assert.equal(normalizeProxyUrl("socks5://proxy.local")?.port, 1080);
  assert.equal(normalizeProxyUrl("socks5h://proxy.local")?.port, 1080);
});

test("normalizeProxyUrl keeps explicit valid ports", () => {
  assert.equal(normalizeProxyUrl("https://proxy.local:8443")?.port, 8443);
});

test("normalizeProxyUrl falls back to default port for port 0", () => {
  assert.equal(normalizeProxyUrl("http://proxy.local:0")?.port, 80);
});

test("normalizeProxyUrl rejects out-of-range ports", () => {
  assert.equal(normalizeProxyUrl("http://proxy.local:99999"), undefined);
});

test("normalizeProxyUrl trims whitespace", () => {
  const settings = normalizeProxyUrl("  socks5://host:1080  ");
  assert.ok(settings);
  assert.equal(settings.hostname, "host");
});

test("normalizeProxyUrl rejects unsupported schemes and garbage", () => {
  assert.equal(normalizeProxyUrl("ftp://proxy.local:21"), undefined);
  assert.equal(normalizeProxyUrl("proxy.local:1080"), undefined);
  assert.equal(normalizeProxyUrl("not a url"), undefined);
  assert.equal(normalizeProxyUrl(""), undefined);
  assert.equal(normalizeProxyUrl("   "), undefined);
  assert.equal(normalizeProxyUrl(null), undefined);
  assert.equal(normalizeProxyUrl(undefined), undefined);
});

test("normalizeProxyUrl rejects overly long urls", () => {
  const long = `socks5://host:${"a".repeat(2100)}`;
  assert.equal(normalizeProxyUrl(long), undefined);
});

test("proxySettingsToUrl round-trips through normalizeProxyUrl", () => {
  const raw = "socks5://us%40er:p%40ss@proxy.example:1080";
  const settings = normalizeProxyUrl(raw);
  assert.ok(settings);
  assert.equal(proxySettingsToUrl(settings), "socks5://us%40er:p%40ss@proxy.example:1080");
});

test("proxySettingsToUrl omits credentials when username is absent", () => {
  const settings = normalizeProxyUrl("http://proxy.local:3128");
  assert.ok(settings);
  assert.equal(proxySettingsToUrl(settings), "http://proxy.local:3128");
});

test("currentProxySettings is unset outside a proxy context", () => {
  assert.equal(currentProxySettings(), undefined);
});

test("runWithProxyContext exposes settings inside the callback", async () => {
  await runWithProxyContext("socks5://host:1080", async () => {
    const settings = currentProxySettings();
    assert.ok(settings);
    assert.equal(settings.scheme, "socks5");
    assert.equal(settings.hostname, "host");
    await Promise.resolve();
    assert.equal(currentProxySettings()?.hostname, "host");
  });
  assert.equal(currentProxySettings(), undefined);
});

test("runWithProxyContext with invalid url leaves settings unset", async () => {
  await runWithProxyContext("garbage", async () => {
    assert.equal(currentProxySettings(), undefined);
  });
});

test("runWithProxyContext without url leaves settings unset", async () => {
  await runWithProxyContext(undefined, async () => {
    assert.equal(currentProxySettings(), undefined);
  });
});

test("nested proxy contexts let the inner one win", async () => {
  await runWithProxyContext("socks5://outer:1080", async () => {
    assert.equal(currentProxySettings()?.hostname, "outer");
    await runWithProxyContext("http://inner:3128", async () => {
      assert.equal(currentProxySettings()?.hostname, "inner");
    });
    assert.equal(currentProxySettings()?.hostname, "outer");
  });
});
const { isAllowedImageUrl, proxyImageUrl } = await import("../lib/image-url.ts");

test("isAllowedImageUrl accepts https steamstatic hosts", () => {
  assert.ok(isAllowedImageUrl("https://steamstatic.com/x.png"));
  assert.ok(isAllowedImageUrl("https://avatars.steamstatic.com/abc.jpg"));
  assert.ok(isAllowedImageUrl("https://cdn.cloudflare.steamstatic.com/steam/apps/10/header.jpg"));
  assert.ok(isAllowedImageUrl("https://shared.fastly.steamstatic.com/y.png"));
});

test("isAllowedImageUrl rejects foreign hosts and protocols", () => {
  assert.equal(isAllowedImageUrl("http://avatars.steamstatic.com/abc.jpg"), false);
  assert.equal(isAllowedImageUrl("https://evil.com/"), false);
  assert.equal(isAllowedImageUrl("https://steamstatic.com.evil.com/x"), false);
  assert.equal(isAllowedImageUrl("https://evil.com/steamstatic.com"), false);
  assert.equal(isAllowedImageUrl("not a url"), false);
  assert.equal(isAllowedImageUrl(""), false);
});

test("proxyImageUrl rewrites allowed urls and passes others through", () => {
  const src = "https://shared.fastly.steamstatic.com/x.jpg";
  const proxied = proxyImageUrl(src);
  assert.equal(proxied, `/api/proxy-image?url=${encodeURIComponent(src)}`);
  const parsed = new URL(proxied, "http://localhost");
  assert.equal(parsed.pathname, "/api/proxy-image");
  assert.equal(parsed.searchParams.get("url"), src);
  assert.equal(proxyImageUrl("https://example.com/x.jpg"), "https://example.com/x.jpg");
  assert.equal(proxyImageUrl(""), "");
});
