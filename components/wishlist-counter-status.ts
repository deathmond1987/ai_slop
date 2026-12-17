import { formatMoney } from "@/lib/i18n-core";
import type { WishlistItemEntry, WishlistTotalResponse } from "@/lib/wishlist-total";

export type WishlistCounterLabels = {
  label: string;
  refreshing: string;
  refreshFailed: string;
  calculating: string;
  private: string;
  unavailable: string;
};

export type WishlistTotalResponseLike = {
  ready?: boolean;
  reason?: string;
};

/** A forced refresh counts as failed when it produced no total and is not merely still in flight or private. */
export function isForcedWishlistRefreshFailure(
  responseOk: boolean,
  data: WishlistTotalResponseLike | null | undefined
): boolean {
  if (!responseOk) return true;
  if (!data) return true;
  if (data.ready === true) return false;
  return (
    data.reason !== "wishlist_fetch_in_progress" &&
    data.reason !== "not_cached" &&
    data.reason !== "wishlist_private" &&
    data.reason !== "wishlist_hidden"
  );
}

export type WishlistCounterStatusKind =
  | "money"
  | "refreshing"
  | "calculating"
  | "private"
  | "unavailable"
  | "placeholder";

export type WishlistCounterStatus = {
  kind: WishlistCounterStatusKind;
  value: string;
  isWorking: boolean;
  totalCents: number | undefined;
  discountTotalCents: number | undefined;
  items: WishlistItemEntry[];
  hasDiscount: boolean;
};

export function buildWishlistCounterStatus(
  total: WishlistTotalResponse | null,
  pending: boolean,
  refreshing: boolean,
  labels: WishlistCounterLabels
): WishlistCounterStatus {
  const totalCents = typeof total?.totalCents === "number" ? total.totalCents : undefined;
  const discountTotalCents =
    typeof total?.discountTotalCents === "number" ? total.discountTotalCents : undefined;
  const items = total?.items ?? total?.discounts ?? [];
  const hasDiscount = items.some(
    (item) => typeof item.discountPercent === "number" && item.discountPercent > 0
  );
  const reason = total?.reason;
  const isPrivate = reason === "wishlist_private" || reason === "wishlist_hidden";
  const isTerminalFailure =
    reason === "wishlist_failed" ||
    reason === "wishlist_unknown" ||
    reason === "no_prices" ||
    reason === "error" ||
    (!total && !pending && !refreshing);
  const isWorking =
    !total?.ready &&
    !isPrivate &&
    !isTerminalFailure &&
    (pending || refreshing || reason === "wishlist_fetch_in_progress" || reason === "not_cached");
  const derived = { isWorking, totalCents, discountTotalCents, items, hasDiscount };

  if (total?.ready && totalCents !== undefined) {
    return { ...derived, kind: "money", value: formatMoney(totalCents, total.currency) };
  }
  if (isWorking) {
    return {
      ...derived,
      kind: refreshing ? "refreshing" : "calculating",
      value: refreshing ? labels.refreshing : labels.calculating,
    };
  }
  if (isPrivate) {
    return { ...derived, kind: "private", value: labels.private };
  }
  if (isTerminalFailure) {
    return { ...derived, kind: "unavailable", value: labels.unavailable };
  }
  return { ...derived, kind: "placeholder", value: "…" };
}