"use client";

import { useRouter } from "next/navigation";
import { memo, useCallback, useState, useSyncExternalStore } from "react";
import { DRAG_MIME } from "./DayDropZone";
import { consumeDragCancelled, consumeDropHandled, markDragCancelled, resetDropHandled } from "./drag-drop-state";
import { tFor, formatDateWithYear } from "@/lib/i18n-core";
import type { TzSpec } from "@/lib/release-time-core";
import type { Lang, UpcomingGame } from "@/lib/types";
import { PriceText } from "./GamePriceText";
import { GameModal } from "./GameModal";
import { ReleaseCountdown } from "./ReleaseCountdown";
import { ReleaseTimeBadge } from "./ReleaseTimeBadge";
import { useSetReleaseDate } from "./use-set-release-date";
import {
  GameCardShell,
  GameCardMedia,
  SourceBadgeList,
  buildSourceBadges,
} from "./GameCardShell";

const subscribeToNothing = () => () => {};
const desktopSnapshot = () => Boolean(window.__TAURI__);
const serverSnapshot = () => false;

function useIsDesktop() {
  return useSyncExternalStore(subscribeToNothing, desktopSnapshot, serverSnapshot);
}

function GameCardBase({
  game,
  lang,
  variant = "grid",
  disableNestedModal = false,
  showReleaseCountdown = false,
  onBlacklist,
  onSetReleaseDate,
  removableFromCalendar = false,
  tz,
}: {
  game: UpcomingGame;
  lang: Lang;
  variant?: "grid" | "row" | "compact";
  disableNestedModal?: boolean;
  showReleaseCountdown?: boolean;
  /** When set, the game modal shows a blacklist action (Early Access list). */
  onBlacklist?: (game: UpcomingGame) => Promise<boolean>;
  /** When set, the card is draggable and the modal can set a release date. */
  onSetReleaseDate?: (game: UpcomingGame, date: string, time?: string | null) => Promise<boolean>;
  /** Calendar cards with a manual date can be dragged out of the calendar to remove them. */
  removableFromCalendar?: boolean;
  /** Resolved display time zone; null falls back to the store PT zone. */
  tz?: TzSpec | null;
}) {
  const t = tFor(lang);
  const [open, setOpen] = useState(false);
  const desktop = useIsDesktop();
  // Grid and list cards have no explicit setter: the modal still offers the
  // date/time editor through the shared POST hook.
  const sharedSetReleaseDate = useSetReleaseDate();
  const setReleaseDate = onSetReleaseDate ?? sharedSetReleaseDate;
  const desktopCard = desktop && !disableNestedModal;
  const cardHref = desktopCard ? undefined : game.steamUrl;
  const cardTarget = desktopCard ? undefined : "_blank";
  const cardRel = desktopCard ? undefined : "noopener noreferrer";
  const cardExternal = desktop && disableNestedModal ? "true" : undefined;

  const close = useCallback(() => setOpen(false), []);
  const activate = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => {
      if (disableNestedModal || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      setOpen(true);
    },
    [disableNestedModal]
  );

  const sourceBadges = buildSourceBadges(game, t);
  const tooltip = game.name;
  const router = useRouter();
  const [removing, setRemoving] = useState(false);
  const clearReleaseDate = async (event?: React.MouseEvent) => {
    event?.preventDefault();
    event?.stopPropagation();
    if (removing) return;
    setRemoving(true);
    try {
      const response = await fetch("/api/release-date", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appid: game.appid }),
      });
      if (response.ok) router.refresh();
    } catch {
      // ignore: the date stays until the next successful removal
    } finally {
      setRemoving(false);
    }
  };
  // Touch and mouse users cannot drag out of the calendar, so show an explicit button.
  const removeButton = removableFromCalendar && game.dateSource === "manual" ? (
    <button
      type="button"
      className="calendar-card-remove"
      title={t("calendar.removeFromCalendar")}
      aria-label={t("calendar.removeFromCalendar")}
      disabled={removing}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void clearReleaseDate();
      }}
    >
      ×
    </button>
  ) : null;
  const draggable = Boolean(onSetReleaseDate || removableFromCalendar);
  const dragProps = draggable
    ? {
        draggable: true,
        onDragStart: (e: React.DragEvent<HTMLAnchorElement>) => {
          resetDropHandled();
          e.dataTransfer.setData(
            DRAG_MIME,
            JSON.stringify({
              appid: game.appid,
              name: game.name,
              headerImage: game.headerImage,
              releaseDate: game.releaseDate,
            })
          );
          e.dataTransfer.effectAllowed = "copyMove";
        },
        onDragCancel: () => {
          markDragCancelled(game.appid);
        },
        onDragEnd: () => {
          // No drop zone took the card: the user dragged it out of the calendar.
          const removesOnDragOut = removableFromCalendar;
          const appid = game.appid;
          window.setTimeout(() => {
            if (consumeDragCancelled(appid)) return;
            if (consumeDropHandled(appid) || !removesOnDragOut || game.dateSource !== "manual") return;
            void clearReleaseDate();
          }, 0);
        },
      }
    : {};
  const modal = open && !disableNestedModal ? (
    <GameModal
      game={game}
      lang={lang}
      tz={tz}
      onClose={close}
      onBlacklist={onBlacklist}
      onSetReleaseDate={setReleaseDate}
    />
  ) : null;
  const dateText = game.releaseDate
    ? formatDateWithYear(game.releaseDate, lang)
    : typeof game.releaseYear === "number"
      ? String(game.releaseYear)
      : t("modal.dateUnknown");

  if (variant === "row") {
    return (
      <>
        <GameCardShell
          className="release-game-card group rounded border border-zinc-300 dark:border-zinc-700 overflow-hidden bg-zinc-50 shadow-sm dark:bg-zinc-900 dark:shadow-none hover:shadow-md transition-shadow text-scale-10 leading-tight cursor-pointer"
          href={cardHref}
          target={cardTarget}
          rel={cardRel}
          external={cardExternal}
          onActivate={activate}
          title={tooltip}
          media={
            <GameCardMedia
              game={game}
              wrapperClassName="release-game-image"
              emptyInnerClassName="release-game-image-empty w-full h-full bg-zinc-200 dark:bg-zinc-800"
              sizes="(max-width: 480px) 72px, (max-width: 640px) 96px, 240px"
              loading="lazy"
            />
          }
        >
          <div className="release-game-info">
            <div className="release-game-title font-medium leading-tight line-clamp-1">{game.name}</div>
            <div className="release-game-date opacity-80">{dateText}</div>
            {showReleaseCountdown && typeof game.releaseTs === "number" ? (
              <ReleaseCountdown
                releaseTs={game.releaseTs}
                lang={lang}
                format="compact"
                className="release-game-countdown text-scale-9 font-medium text-amber-700 dark:text-amber-400"
              />
            ) : null}
            <PriceText game={game} t={t} className="release-game-price justify-end" />
            {sourceBadges.length ? (
              <div className="release-game-badges">
                <SourceBadgeList badges={sourceBadges} />
              </div>
            ) : null}
          </div>
        </GameCardShell>

        {modal}
      </>
    );
  }

  if (variant === "compact") {
    return (
      <>
        <GameCardShell
          className="compact-game-card group rounded border border-zinc-300 dark:border-zinc-700 overflow-hidden bg-zinc-50 shadow-sm dark:bg-zinc-900 dark:shadow-none hover:shadow-md transition-shadow text-scale-10 leading-tight cursor-pointer"
          href={cardHref}
          target={cardTarget}
          rel={cardRel}
          external={cardExternal}
          onActivate={activate}
          title={tooltip}
          dragProps={dragProps}
          media={
            <GameCardMedia
              game={game}
              wrapperClassName="compact-game-media"
              emptyClassName="compact-game-media bg-zinc-200 dark:bg-zinc-800"
              sizes="(max-width: 1024px) 100vw, 22rem"
              loading="lazy"
            />
          }
        >
          <div className="compact-game-info">
            <div className="compact-game-title font-medium leading-tight line-clamp-2 min-w-0">{game.name}</div>
            <PriceText game={game} t={t} className="compact-game-price text-scale-9" />
          </div>
        </GameCardShell>

        {modal}
      </>
    );
  }

  return (
    <>
      <GameCardShell
        className="calendar-game-card group rounded border border-zinc-300 dark:border-zinc-700 overflow-hidden bg-zinc-50 shadow-sm dark:bg-zinc-900 dark:shadow-none hover:shadow-md transition-shadow text-scale-10 leading-tight cursor-pointer"
        href={cardHref}
        target={cardTarget}
        rel={cardRel}
        external={cardExternal}
        onActivate={activate}
        title={tooltip}
        dragProps={dragProps}
        removeButton={removeButton}
        media={
          <GameCardMedia
            game={game}
            wrapperClassName="calendar-game-media"
            emptyClassName="calendar-game-media bg-zinc-200 dark:bg-zinc-800"
            sizes="(max-width: 480px) 100vw, 220px"
            loading="eager"
          />
        }
      >
        <div className="calendar-game-info">
          <div className="font-medium leading-tight line-clamp-1 min-w-0">{game.name}</div>
          <PriceText game={game} t={t} className="calendar-game-price text-scale-9" />
          <div className="calendar-game-badges">
            <SourceBadgeList badges={sourceBadges} />
            {typeof game.releaseTs === "number" ? (
              <ReleaseTimeBadge
                releaseTs={game.releaseTs}
                tz={tz}
                lang={lang}
                className="calendar-game-time ml-auto text-scale-9 text-yellow-500 dark:text-yellow-400"
              />
            ) : null}
          </div>
        </div>
      </GameCardShell>

      {modal}
    </>
  );
}

export const GameCard = memo(GameCardBase);