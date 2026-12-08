import { createHash, timingSafeEqual } from "node:crypto";

export function hashKey(key) {
  return createHash("sha256").update(key).digest("hex");
}

export function parseIngestKeysEnv(raw) {
  return String(raw ?? "")
    .split(/[,\s]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

export function createKeyMatcher(rawEnv) {
  const keys = parseIngestKeysEnv(rawEnv);
  const hashes = [...new Set(keys.map(hashKey))];
  return {
    keyCount: keys.length,
    matches(key) {
      if (typeof key !== "string" || key.length === 0 || key.length > 256) return false;
      const candidate = Buffer.from(hashKey(key), "hex");
      let matched = false;
      for (const hash of hashes) {
        const expected = Buffer.from(hash, "hex");
        if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
          matched = true;
        }
      }
      return matched;
    },
  };
}