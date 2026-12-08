export function readConfig(env = process.env) {
  const port = Number.parseInt(env.BRIDGE_PORT ?? "", 10);
  const ttlDays = Number.parseInt(env.BRIDGE_FEED_TTL_DAYS ?? "", 10);
  const maxIngestBytes = Number.parseInt(env.BRIDGE_MAX_INGEST_BYTES ?? "", 10);
  const feedRatePerMin = Number.parseInt(env.BRIDGE_FEED_RATE_PER_MIN ?? "", 10);
  const ingestRatePerMin = Number.parseInt(env.BRIDGE_INGEST_RATE_PER_MIN ?? "", 10);

  const positiveInt = (value, fallback, max = Number.MAX_SAFE_INTEGER) =>
    Number.isInteger(value) && value > 0 && value <= max ? value : fallback;

  return {
    host: env.BRIDGE_HOST || "0.0.0.0",
    port: positiveInt(port, 3001, 65535),
    dbPath: env.BRIDGE_DB_PATH || "/app/data/bridge.sqlite",
    ingestKeysRaw: env.BRIDGE_INGEST_KEYS ?? "",
    version: env.BRIDGE_VERSION || "dev",
    feedTtlMs: positiveInt(ttlDays, 60) * 86_400_000,
    maxIngestBytes: positiveInt(maxIngestBytes, 5 * 1024 * 1024),
    feedRatePerMin: positiveInt(feedRatePerMin, 60),
    ingestRatePerMin: positiveInt(ingestRatePerMin, 30),
  };
}