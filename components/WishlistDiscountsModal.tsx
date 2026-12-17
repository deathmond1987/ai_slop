"use client";

import { GameCard } from "@/components/GameCard";
import { ModalShell } from "@/components/ModalShell";
import { Spinner } from "@/components/Spinner";
import { formatMoney, formatTemplate, tFor } from "@/lib/i18n-core";
import type { Lang, SteamPriceOverview, UpcomingGame } from "@/lib/types";
import type { WishlistItemEntry } from "@/lib/wishlist-total";

export function WishlistDiscountsModal({
  lang,
  items,
  totalSavingsCents,
  currency,
  refreshing,
  refreshingLabel,
  refreshFailed,
  refreshFailedLabel,
  onClose,
}: {
  lang: Lang;
  items: WishlistItemEntry[];
  totalSavingsCents: number;
  currency: string | null | undefined;
  refreshing: boolean;
  refreshingLabel: string;
  refreshFailed: boolean;
  refreshFailedLabel: string;
  onClose: () => void;
}) {
  const t = tFor(lang);
  const fallbackCurrency = currency ?? items.find((item) => item.currency)?.currency ?? null;
  const savings = totalSavingsCents > 0
    ? formatMoney(totalSavingsCents, fallbackCurrency)
    : null;

  return (
    <ModalShell
      titleId="wishlist-games-title"
      title={t("wishlist.title")}
      subtitle={
        savings ? formatTemplate(t("discount.savings"), { amount: savings }) : null
      }
      headerRight={
        refreshing ? (
          <span
            role="status"
            title={refreshingLabel}
            aria-label={refreshingLabel}
            className="inline-flex items-center"
          >
            <Spinner className="h-3.5 w-3.5" />
          </span>
        ) : refreshFailed ? (
          <span
            role="status"
            title={refreshFailedLabel}
            className="text-xs whitespace-nowrap opacity-70"
          >
            {refreshFailedLabel}
          </span>
        ) : null
      }
      onClose={onClose}
    >
      {items.map((item) => {
        const itemCurrency = item.currency ?? fallbackCurrency;
        const priceOverview: SteamPriceOverview | undefined =
          typeof item.finalCents === "number"
            ? {
                currency: itemCurrency ?? "",
                final: item.finalCents,
                initial: item.initialCents,
                discount_percent: item.discountPercent,
                final_formatted:
                  item.finalFormatted ?? formatMoney(item.finalCents, itemCurrency),
                initial_formatted:
                  item.initialFormatted ??
                  (typeof item.initialCents === "number"
                    ? formatMoney(item.initialCents, itemCurrency)
                    : undefined),
              }
            : undefined;
        const game: UpcomingGame = {
          appid: item.appid,
          name: item.name,
          steamUrl: item.steamUrl,
          sources: ["wishlist"],
          releaseDate: item.releaseDate ?? null,
          releaseYear: item.releaseYear,
          dateSource: item.dateSource ?? "unknown",
          headerImage: item.headerImage,
          steamType: item.steamType,
          isFree: item.isFree,
          fullgame: item.fullgame,
          genres: item.genres,
          developer: item.developer,
          publisher: item.publisher,
          price: priceOverview,
        };

        return (
          <GameCard
            key={item.appid}
            game={game}
            lang={lang}
            variant="row"
            disableNestedModal
          />
        );
      })}
    </ModalShell>
  );
}
