import { formatTemplate } from "@/lib/i18n-core";
import { formatMoney } from "@/lib/money";
import type { SteamPriceOverview, UpcomingGame } from "@/lib/types";

function priceNumberText(
  price: SteamPriceOverview | undefined,
  cents: number | undefined
): string | undefined {
  if (!price || typeof cents !== "number" || cents <= 0) return undefined;
  return formatMoney(cents, price.currency);
}

function priceParts(game: UpcomingGame): {
  priceText?: string;
  initialPriceText?: string;
  discount: number;
} {
  const price = game.price;
  const discount = typeof price?.discount_percent === "number" ? price.discount_percent : 0;
  const priceText =
    priceNumberText(price, price?.final) || price?.final_formatted || price?.initial_formatted;
  return {
    priceText: priceText || undefined,
    initialPriceText:
      discount > 0
        ? priceNumberText(price, price?.initial) || price?.initial_formatted
        : undefined,
    discount,
  };
}

export function PriceText({
  game,
  t,
  className = "",
}: {
  game: UpcomingGame;
  t: (key: string) => string;
  className?: string;
}) {
  const { priceText, initialPriceText, discount } = priceParts(game);
  if (!priceText || game.sources.includes("library")) return null;

  return (
    <span className={`flex flex-wrap items-baseline gap-1 ${className}`}>
      {initialPriceText ? <span className="line-through opacity-60">{initialPriceText}</span> : null}
      <span className={discount > 0 ? "font-medium" : undefined}>{priceText}</span>
      {discount > 0 ? (
        <span className="text-emerald-700 dark:text-emerald-400 font-medium">
          {formatTemplate(t("calendar.discount"), { percent: discount })}
        </span>
      ) : null}
    </span>
  );
}