let currentSeconds = Math.floor(Date.now() / 1000);
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
  const next = Math.floor(Date.now() / 1000);
  if (next === currentSeconds) return;
  currentSeconds = next;
  for (const listener of listeners) listener();
}

/** Shared one-second ticker for clocks and countdowns; stops when unused. */
export function subscribeReleaseTime(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) timer = setInterval(tick, 1000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function getReleaseNowSeconds(): number {
  return currentSeconds;
}