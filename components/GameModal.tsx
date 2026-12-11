import { useState } from "react";
import Image from "next/image";
import { proxyImageUrl } from "@/lib/image-url";
import { tFor, formatDateWithYear, formatPlaytime, formatTemplate } from "@/lib/i18n-core";
import { localTimeFromTs, type TzSpec } from "@/lib/release-time-core";
import { steamAppUrl } from "@/lib/steam-app";
import type { Lang, UpcomingGame } from "@/lib/types";
import { PriceText } from "./GamePriceText";
import { ModalOverlay } from "./ModalOverlay";
import { ReleaseCountdown } from "./ReleaseCountdown";

export function GameModal({
  game,
  lang,
  tz,
  onClose,
  onBlacklist,
  onSetReleaseDate,
}: {
  game: UpcomingGame;
  lang: Lang;
  /** Resolved display time zone; null falls back to the store PT zone. */
  tz?: TzSpec | null;
  onClose: () => void;
  onBlacklist?: (game: UpcomingGame) => Promise<boolean>;
  onSetReleaseDate?: (game: UpcomingGame, date: string, time?: string | null) => Promise<boolean>;
}) {
  const t = tFor(lang);
  const [blacklistState, setBlacklistState] = useState<"idle" | "pending" | "failed">("idle");
  const [dateOpen, setDateOpen] = useState(false);
  const [dateValue, setDateValue] = useState(game.releaseDate ?? "");
  const [timeValue, setTimeValue] = useState(() =>
    game.releaseTime ??
    (typeof game.releaseTs === "number" ? localTimeFromTs(game.releaseTs, tz ?? null) : "")
  );
  const [dateState, setDateState] = useState<"idle" | "pending" | "failed">("idle");

  const saveDate = async () => {
    if (!onSetReleaseDate || !dateValue || dateState === "pending") return;
    setDateState("pending");
    const ok = await onSetReleaseDate(game, dateValue, timeValue);
    if (ok) onClose();
    else setDateState("failed");
  };
  const blacklist = async () => {
    if (!onBlacklist || blacklistState === "pending") return;
    setBlacklistState("pending");
    const ok = await onBlacklist(game);
    if (ok) onClose();
    else setBlacklistState("failed");
  };
  const dateText = game.releaseDate
    ? formatDateWithYear(game.releaseDate, lang)
    : typeof game.releaseYear === "number"
      ? String(game.releaseYear)
      : t("modal.dateUnknown");
  const fullgameName = game.fullgame?.name || formatTemplate(t("common.steamApp"), { appid: game.fullgame?.appid ?? "" });

  return (
    <ModalOverlay
      onClose={onClose}
      overlayClassName="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      ariaLabel={game.name}
    >
      <div className="max-w-md w-full max-h-[90vh] overflow-y-auto rounded-lg bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 shadow-2xl">
        {game.headerImage ? (
          <Image
            src={proxyImageUrl(game.headerImage)}
            alt={game.name}
            unoptimized
            width={460}
            height={215}
            className="w-full h-40 object-cover"
            sizes="(max-width: 767px) 100vw, 448px"
          />
        ) : (
          <div className="w-full h-24 bg-zinc-200 dark:bg-zinc-800" />
        )}
        <div className="p-4">
          <div>
            <h2 className="text-lg font-semibold leading-tight">{game.name}</h2>
            <div className="mt-1 opacity-70 text-xs">
              {t("modal.appid")}: {game.appid}
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded bg-zinc-200 dark:bg-zinc-800 px-2 py-0.5">
              {dateText}
            </span>
            {typeof game.releaseTs === "number" ? (
              <ReleaseCountdown
                releaseTs={game.releaseTs}
                lang={lang}
                format="compact"
                className="rounded bg-amber-200 text-amber-900 dark:bg-amber-950 dark:text-amber-100 px-2 py-0.5 font-medium"
              />
            ) : null}
            {game.sources.includes("wishlist") && (
              <span className="rounded bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100 px-2 py-0.5">
                {t("modal.inWishlist")}
              </span>
            )}
            {game.sources.includes("library") && (
              <span className="rounded bg-emerald-200 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100 px-2 py-0.5">
                {t("modal.inLibrary")}
              </span>
            )}
            {game.isFree && (
              <span className="rounded bg-green-200 text-green-900 px-2 py-0.5 font-medium">
                {t("modal.isFree")}
              </span>
            )}
          </div>

          {game.price && !game.sources.includes("library") ? (
            <div className="mt-2 text-sm">
              <span className="opacity-70 text-xs">{t("modal.price")}: </span>
              <PriceText game={game} t={t} />
              {game.priceCc ? (
                <span className="opacity-70 text-xs">
                  {" · "}
                  {formatTemplate(t("modal.priceRegion"), { region: game.priceCc.toUpperCase() })}
                </span>
              ) : null}
            </div>
          ) : null}

          {game.fullgame && (
            <div className="mt-2 text-sm">
              <span className="opacity-70 text-xs">{t("modal.fullGame")}: </span>
              <a
                        href={steamAppUrl(game.fullgame.appid)}
                target="_blank"
                rel="noopener noreferrer"
                data-external="true"
                className="hover:underline"
              >
                {fullgameName}
              </a>
            </div>
          )}

          {game.genres?.length ? (
            <div className="mt-3 text-sm">
              <div className="opacity-70 text-xs">{t("modal.genres")}</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {game.genres.map((g) => (
                  <span
                    key={g}
                    className="rounded bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs"
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {game.developer ? (
            <div className="mt-2 text-sm">
              <span className="opacity-70 text-xs">{t("modal.developer")}: </span>
              <span>{game.developer}</span>
            </div>
          ) : null}

          {game.publisher ? (
            <div className="mt-1 text-sm">
              <span className="opacity-70 text-xs">{t("modal.publisher")}: </span>
              <span>{game.publisher}</span>
            </div>
          ) : null}

          {game.isEarlyAccess && typeof game.playtimeForever === "number" ? (
            <div className="mt-2 text-sm">
              <span className="opacity-70 text-xs">{t("modal.playtime")}: </span>
              <span>{formatPlaytime(game.playtimeForever, lang)}</span>
            </div>
          ) : null}

          {onSetReleaseDate && dateOpen ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-xs opacity-70" htmlFor={`release-date-${game.appid}`}>
                {t("modal.releaseDateLabel")}
              </label>
              <input
                id={`release-date-${game.appid}`}
                type="date"
                value={dateValue}
                onChange={(e) => setDateValue(e.target.value)}
                className="rounded border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <label className="text-xs opacity-70" htmlFor={`release-time-${game.appid}`}>
                {t("modal.releaseTimeLabel")}
              </label>
              <input
                id={`release-time-${game.appid}`}
                type="time"
                value={timeValue}
                onChange={(e) => setTimeValue(e.target.value)}
                className="rounded border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              />
              <button
                type="button"
                onClick={() => void saveDate()}
                disabled={!dateValue || dateState === "pending"}
                className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {dateState === "failed" ? t("modal.blacklistFailed") : t("modal.saveReleaseDate")}
              </button>
            </div>
          ) : null}

          <div className="mt-4 flex gap-2">
            <a
              href={game.steamUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-external="true"
              className="inline-flex items-center justify-center rounded bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 py-1.5 font-medium"
            >
              {t("modal.openSteam")}
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded border border-zinc-300 dark:border-zinc-700 text-sm px-3 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {t("modal.close")}
            </button>
            {onSetReleaseDate ? (
              <button
                type="button"
                onClick={() => setDateOpen((open) => !open)}
                className="inline-flex items-center justify-center rounded border border-zinc-300 dark:border-zinc-700 text-sm px-3 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {t("modal.setReleaseDate")}
              </button>
            ) : null}
            {onBlacklist ? (
              <button
                type="button"
                onClick={() => void blacklist()}
                disabled={blacklistState === "pending"}
                title={blacklistState === "failed" ? t("modal.blacklistFailed") : undefined}
                className="ml-auto inline-flex items-center justify-center rounded bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm px-3 py-1.5 font-medium"
              >
                {blacklistState === "failed" ? t("modal.blacklistFailed") : t("modal.blacklist")}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </ModalOverlay>
  );
}