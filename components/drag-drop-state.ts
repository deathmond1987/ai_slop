let dropHandledAppid: number | null = null;
let dragCancelledAppid: number | null = null;

/** Clears any stale drop or cancel mark when a new drag begins. */
export function resetDropHandled(): void {
  dropHandledAppid = null;
  dragCancelledAppid = null;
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

/** Marks that the user cancelled the drag (Esc); dragend must not delete the card. */
export function markDragCancelled(appid: number): void {
  dragCancelledAppid = appid;
}

export function consumeDragCancelled(appid: number): boolean {
  const cancelled = dragCancelledAppid === appid;
  dragCancelledAppid = null;
  return cancelled;
}