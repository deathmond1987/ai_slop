import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const auth = await import("../lib/auth.ts");

test("M-05: login URL must bind a per-browser state nonce into the signed return_to", () => {
  // Login CSRF: Steam signs return_to and echoes it in the assertion, but with
  // a static return_to an attacker can run their own login, then replay the
  // signed callback URL to a victim — the victim's browser installs the
  // attacker's session (signature is genuine, so check_authentication passes).
  // The nonce must ride inside return_to so it is covered by the signature.
  const url = new URL(auth.buildSteamOpenIdLoginUrl("https://calendar.example", "nonce-123"));
  const returnTo = new URL(url.searchParams.get("openid.return_to") ?? "");
  assert.equal(returnTo.origin + returnTo.pathname, "https://calendar.example/auth/callback");
  assert.equal(returnTo.searchParams.get("state"), "nonce-123");
});

test("M-05: a pure helper extracts the state nonce from the verified return_to", () => {
  assert.equal(typeof auth.extractLoginState, "function");
  assert.equal(
    auth.extractLoginState("https://calendar.example/auth/callback?state=abc123"),
    "abc123"
  );
  assert.equal(auth.extractLoginState("https://calendar.example/auth/callback"), null);
  assert.equal(auth.extractLoginState(null), null);
});

test("M-05: the login route must issue the state nonce as a cookie", () => {
  const route = readFileSync(new URL("../app/auth/login/route.ts", import.meta.url), "utf8");
  assert.match(route, /randomBytes|randomUUID/, "login must generate a random nonce");
  assert.match(route, /steam_login_state|LOGIN_STATE_COOKIE/, "nonce must be persisted as a cookie");
  assert.match(route, /buildSteamOpenIdLoginUrl\([^)]*,/, "nonce must be passed into the login URL");
});

test("M-05: the callback route must compare the cookie nonce before saving the session", () => {
  const route = readFileSync(new URL("../app/auth/callback/route.ts", import.meta.url), "utf8");
  assert.match(route, /steam_login_state|LOGIN_STATE_COOKIE/, "callback must read the state cookie");
  assert.match(route, /openid\.return_to/, "callback must read the verified return_to");
  assert.match(route, /auth\/error/, "callback must reject a state mismatch");
});

test("M-05: side effect — return_to stays signed so the nonce is tamper-evident", () => {
  // Green before and after the patch: collectSignedOpenIdParams must keep
  // passing openid.return_to through to check_authentication when it is in
  // openid.signed, otherwise the embedded nonce would not be signature-bound.
  const signed = "op_endpoint,identity,return_to,response_nonce,assoc_handle";
  const params = new URLSearchParams({
    "openid.ns": auth.STEAM_OPENID_NS,
    "openid.mode": "id_res",
    "openid.signed": signed,
    "openid.sig": "signature",
    "openid.return_to": "https://calendar.example/auth/callback?state=abc123",
  });
  const verifyBody = auth.collectSignedOpenIdParams(params);
  assert.equal(
    verifyBody.get("openid.return_to"),
    "https://calendar.example/auth/callback?state=abc123"
  );
});