let dropHandledAppid: number | null = null;

/** Clears any stale drop mark when a new drag begins. */
export function resetDropHandled(): void {
  dropHandledAppid = null;
}

/** Marks that a drag was consumed by a drop zone (drop fires before dragend). */
export function markDropHandled(appid: number): void {
  dropHandledAppid = appid;
}

export function consumeDropHandled(appid: number): boolean {
  const handled = dropHandledAppid === appid;
  dropHandledAppid = null;
  return handled;
}