import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const { getExternalOriginFromHeaders, shouldUseSecureSessionCookie } = await import(
  "../lib/requestOrigin.ts"
);

function withEnv(overrides: Record<string, string | undefined>, run: () => void) {
  const saved = new Map<string, string | undefined>();
  try {
    for (const [key, value] of Object.entries(overrides)) {
      saved.set(key, process.env[key]);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("M-04: production must not build the external origin from client Host headers without AUTH_BASE_URL", () => {
  // Host/X-Forwarded-Host poisoning: without AUTH_BASE_URL the origin comes
  // from request headers, so Steam's return_to/realm and the callback/logout
  // redirects can point at an attacker-controlled host. Production must fail
  // fast instead of silently trusting the headers.
  withEnv({ NODE_ENV: "production", AUTH_BASE_URL: undefined }, () => {
    const headers = new Headers({ host: "evil.example" });
    assert.throws(
      () => getExternalOriginFromHeaders(headers),
      /AUTH_BASE_URL/,
      "M-04: production without AUTH_BASE_URL must reject header-derived origins"
    );
  });
});

test("M-04: side effect — AUTH_BASE_URL wins and dev header trust stays", () => {
  withEnv({ AUTH_BASE_URL: "https://calendar.example/" }, () => {
    assert.equal(
      getExternalOriginFromHeaders(new Headers({ host: "evil.example" })),
      "https://calendar.example"
    );
  });
  withEnv({ NODE_ENV: "development", AUTH_BASE_URL: undefined }, () => {
    assert.equal(
      getExternalOriginFromHeaders(new Headers({ host: "localhost:3000" })),
      "http://localhost:3000"
    );
  });
});

test("N-11: production ignores x-forwarded-proto and fails closed without AUTH_BASE_URL", () => {
  // Attacker-set x-forwarded-proto: http must not decide the session-cookie
  // Secure flag on a directly exposed prod deploy; without AUTH_BASE_URL the
  // fail-closed throw in getExternalOriginFromHeaders has to win instead.
  withEnv(
    { NODE_ENV: "production", AUTH_BASE_URL: undefined, COOKIE_SECURE: undefined },
    () => {
      assert.throws(
        () =>
          shouldUseSecureSessionCookie(
            new Headers({ "x-forwarded-proto": "http", host: "calendar.example" })
          ),
        /AUTH_BASE_URL/,
        "N-11: production must not trust x-forwarded-proto before the fail-closed check"
      );
    }
  );
});

test("N-11: COOKIE_SECURE and AUTH_BASE_URL still decide in production", () => {
  withEnv(
    { NODE_ENV: "production", AUTH_BASE_URL: "https://calendar.example", COOKIE_SECURE: undefined },
    () => {
      assert.equal(
        shouldUseSecureSessionCookie(new Headers({ "x-forwarded-proto": "http" })),
        true
      );
    }
  );
  withEnv({ NODE_ENV: "production", AUTH_BASE_URL: undefined, COOKIE_SECURE: "0" }, () => {
    assert.equal(
      shouldUseSecureSessionCookie(new Headers({ "x-forwarded-proto": "https" })),
      false
    );
  });
});

test("N-11: outside production x-forwarded-proto stays trusted", () => {
  withEnv(
    { NODE_ENV: "development", AUTH_BASE_URL: undefined, COOKIE_SECURE: undefined },
    () => {
      assert.equal(
        shouldUseSecureSessionCookie(
          new Headers({ "x-forwarded-proto": "http", host: "localhost:3000" })
        ),
        false
      );
      assert.equal(
        shouldUseSecureSessionCookie(
          new Headers({ "x-forwarded-proto": "https", host: "localhost:3000" })
        ),
        true
      );
    }
  );
});