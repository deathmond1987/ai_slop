export function createRateLimiter(options = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 60;
  const now = options.now ?? (() => Date.now());
  const cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
  const hits = new Map();
  let timer;

  function sweep() {
    const cutoff = now() - windowMs;
    for (const [key, bucket] of hits) {
      if (bucket.startedAt < cutoff) hits.delete(key);
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(sweep, cleanupIntervalMs);
    timer.unref?.();
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
  }

  function check(key) {
    const at = now();
    const bucket = hits.get(key);
    if (!bucket || at - bucket.startedAt >= windowMs) {
      hits.set(key, { startedAt: at, count: 1 });
      return { allowed: true, remaining: Math.max(0, maxRequests - 1), retryAfterMs: 0 };
    }
    bucket.count += 1;
    const allowed = bucket.count <= maxRequests;
    return {
      allowed,
      remaining: Math.max(0, maxRequests - bucket.count),
      retryAfterMs: allowed ? 0 : bucket.startedAt + windowMs - at,
    };
  }

  return { check, start, stop, sweep };
}