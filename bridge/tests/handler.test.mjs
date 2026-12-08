import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { SAMPLE_ICS, startTestServer } from "./helpers.mjs";
import { createHash } from "node:crypto";

const TOKEN = "AbCdEf0123456789_-token";
const KEYS = "ingest-key-one,ingest-key-two";

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

describe("bridge http handler", () => {
  let server;

  before(async () => {
    server = await startTestServer({ keys: KEYS });
  });

  after(async () => {
    await server.close();
  });

  it("serves healthz with counts", async () => {
    const response = await fetch(`${server.url}/healthz`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.version, "test");
    assert.equal(typeof body.feeds, "number");
  });

  it("rejects ingest without or with a wrong bearer key", async () => {
    const noAuth = await fetch(`${server.url}/ingest`, {
      method: "POST",
      body: JSON.stringify({ token: TOKEN, ics: SAMPLE_ICS }),
    });
    assert.equal(noAuth.status, 401);

    const wrongAuth = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: { authorization: "Bearer nope" },
      body: JSON.stringify({ token: TOKEN, ics: SAMPLE_ICS }),
    });
    assert.equal(wrongAuth.status, 401);
  });

  it("ingests a valid snapshot and serves it back as text/calendar", async () => {
    const ingest = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: { authorization: `Bearer ${KEYS.split(",")[0].trim()}` },
      body: JSON.stringify({ token: TOKEN, ics: SAMPLE_ICS, generatedAt: "2027-01-01T00:00:00.000Z" }),
    });
    assert.equal(ingest.status, 200);
    assert.deepEqual(await ingest.json(), { ok: true });

    const feed = await fetch(`${server.url}/f/${TOKEN}`);
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get("content-type"), /^text\/calendar/);
    assert.equal(feed.headers.get("cache-control"), "no-cache");
    assert.match(feed.headers.get("x-robots-tag"), /noindex/);
    assert.ok(feed.headers.get("etag"));
    assert.ok(feed.headers.get("last-modified"));
    assert.equal(await feed.text(), SAMPLE_ICS);
  });

  it("answers 304 for a matching If-None-Match (with weak prefix)", async () => {
    const feed = await fetch(`${server.url}/f/${TOKEN}`);
    const etag = feed.headers.get("etag");
    await feed.body?.cancel();

    const conditional = await fetch(`${server.url}/f/${TOKEN}`, {
      headers: { "if-none-match": `W/${etag}` },
    });
    assert.equal(conditional.status, 304);
  });

  it("answers HEAD for healthz and feeds without a body", async () => {
    const health = await fetch(`${server.url}/healthz`, { method: "HEAD" });
    assert.equal(health.status, 200);
    assert.ok(health.headers.get("content-length"));
    assert.equal((await health.arrayBuffer()).byteLength, 0);

    const feed = await fetch(`${server.url}/f/${TOKEN}`, { method: "HEAD" });
    assert.equal(feed.status, 200);
    assert.match(feed.headers.get("content-type"), /^text\/calendar/);
    assert.equal(Number(feed.headers.get("content-length")), Buffer.byteLength(SAMPLE_ICS));
    assert.equal((await feed.arrayBuffer()).byteLength, 0);

    const conditional = await fetch(`${server.url}/f/${TOKEN}`, {
      method: "HEAD",
      headers: { "if-none-match": feed.headers.get("etag") ?? "" },
    });
    assert.equal(conditional.status, 304);

    const unknown = await fetch(`${server.url}/f/UnknownToken0000000000`, { method: "HEAD" });
    assert.equal(unknown.status, 404);
  });

  it("returns 404 for unknown or malformed tokens", async () => {
    const unknown = await fetch(`${server.url}/f/UnknownToken0000000000`);
    assert.equal(unknown.status, 404);

    const malformed = await fetch(`${server.url}/f/not%20a%20valid%20token`);
    assert.equal(malformed.status, 404);

    const tooShort = await fetch(`${server.url}/f/short`);
    assert.equal(tooShort.status, 404);
  });

  it("rejects invalid ingest payloads", async () => {
    const auth = { authorization: `Bearer ${KEYS.split(",")[1].trim()}` };

    const badJson = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: auth,
      body: "{not json",
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).error, "invalid_json");

    const badToken = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ token: "x", ics: SAMPLE_ICS }),
    });
    assert.equal(badToken.status, 400);
    assert.equal((await badToken.json()).error, "invalid_token");

    const badIcs = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ token: TOKEN, ics: "BEGIN:VEVENT\nEND:VEVENT" }),
    });
    assert.equal(badIcs.status, 400);
    assert.equal((await badIcs.json()).error, "invalid_ics");
  });

  it("deletes feeds through authenticated ingest", async () => {
    const token = "DeleteMeToken0000000001";
    const auth = { authorization: "Bearer ingest-key-two" };

    const create = await fetch(`${server.url}/ingest`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ token, ics: SAMPLE_ICS }),
    });
    assert.equal(create.status, 200);

    const remove = await fetch(`${server.url}/ingest`, {
      method: "DELETE",
      headers: auth,
      body: JSON.stringify({ token }),
    });
    assert.equal(remove.status, 200);
    assert.deepEqual(await remove.json(), { ok: true, deleted: true });

    const removeAgain = await fetch(`${server.url}/ingest`, {
      method: "DELETE",
      headers: auth,
      body: JSON.stringify({ token }),
    });
    assert.deepEqual(await removeAgain.json(), { ok: true, deleted: false });

    const gone = await fetch(`${server.url}/f/${token}`);
    assert.equal(gone.status, 404);
  });

  it("rejects unknown routes and methods", async () => {
    const unknown = await fetch(`${server.url}/nope`);
    assert.equal(unknown.status, 404);

    const put = await fetch(`${server.url}/ingest`, { method: "PUT" });
    assert.equal(put.status, 405);
  });
});

describe("bridge http handler limits", () => {
  it("rejects oversized ingest bodies with 413", async () => {
    const server = await startTestServer({ keys: "key", maxIngestBytes: 200 });
    try {
      const response = await fetch(`${server.url}/ingest`, {
        method: "POST",
        headers: { authorization: "Bearer key" },
        body: JSON.stringify({ token: TOKEN, ics: `BEGIN:VCALENDAR\n${"x".repeat(500)}\nEND:VCALENDAR` }),
      });
      assert.equal(response.status, 413);
      assert.equal((await response.json()).error, "payload_too_large");
    } finally {
      await server.close();
    }
  });

  it("rate-limits feed fetches per ip", async () => {
    const server = await startTestServer({ keys: "key", feedRatePerMin: 2 });
    try {
      await server.store.upsertFeed(hash(TOKEN), SAMPLE_ICS, null, Date.now());
      const first = await fetch(`${server.url}/f/${TOKEN}`);
      assert.equal(first.status, 200);
      await first.body?.cancel();
      const second = await fetch(`${server.url}/f/${TOKEN}`);
      assert.equal(second.status, 200);
      await second.body?.cancel();
      const third = await fetch(`${server.url}/f/${TOKEN}`);
      assert.equal(third.status, 429);
      assert.equal((await third.json()).error, "rate_limited");
    } finally {
      await server.close();
    }
  });

  it("never leaks full tokens in healthz or feed responses", async () => {
    const server = await startTestServer({ keys: "key" });
    try {
      await server.store.upsertFeed(hash(TOKEN), SAMPLE_ICS, null, Date.now());
      const health = await fetch(`${server.url}/healthz`);
      const healthText = await health.text();
      assert.ok(!healthText.includes(TOKEN));

      const feed = await fetch(`${server.url}/f/${TOKEN}`);
      const feedText = await feed.text();
      assert.ok(!feedText.includes(hash(TOKEN)));
    } finally {
      await server.close();
    }
  });
});