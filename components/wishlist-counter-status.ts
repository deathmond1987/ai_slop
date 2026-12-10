import { formatMoney } from "@/lib/i18n-core";
import type { Lang } from "@/lib/types";
import type { WishlistItemEntry, WishlistTotalResponse } from "@/lib/wishlist-total";

export type WishlistCounterLabels = {
  label: string;
  refresh: string;
  refreshing: string;
  calculating: string;
  private: string;
  unavailable: string;
};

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
  lang: Lang,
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
  const isPrivate = reason === "wishlist_private";
  const isTerminalFailure =
    reason === "wishlist_failed" ||
    reason === "wishlist_unknown" ||
    reason === "error" ||
    (!total && !pending && !refreshing);
  const isWorking =
    !total?.ready &&
    !isPrivate &&
    !isTerminalFailure &&
    (pending || refreshing || reason === "wishlist_fetch_in_progress" || reason === "not_cached");
  const derived = { isWorking, totalCents, discountTotalCents, items, hasDiscount };

  if (total?.ready && totalCents !== undefined) {
    return { ...derived, kind: "money", value: formatMoney(totalCents, total.currency, lang) };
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