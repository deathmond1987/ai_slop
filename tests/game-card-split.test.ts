import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const gameCardSource = read("components/GameCard.tsx");
const removeHookSource = read("components/use-remove-release-date.ts");
const gameModalSource = read("components/GameModal.tsx");
const priceSource = read("components/GamePriceText.tsx");
const shellSource = read("components/GameCardShell.tsx");

test("GameCard delegates modal, price and shell markup to dedicated modules", () => {
  assert.ok(gameCardSource.includes("export const GameCard = memo(GameCardBase);"));
  for (const prop of [
    "game",
    "lang",
    "variant",
    "disableNestedModal",
    "showReleaseCountdown",
    "onBlacklist",
    "onSetReleaseDate",
    "removableFromCalendar",
    "tz",
  ]) {
    assert.ok(gameCardSource.includes(`${prop}`), `missing prop ${prop}`);
  }
  assert.ok(gameCardSource.includes('from "./GameModal"'));
  assert.ok(gameCardSource.includes('from "./GamePriceText"'));
  assert.ok(gameCardSource.includes('from "./GameCardShell"'));
  assert.ok(!gameCardSource.includes("createPortal"));
  assert.ok(!gameCardSource.includes("function GameModal"));
  assert.ok(!gameCardSource.includes("priceParts"));
  assert.ok(!gameCardSource.includes("function PriceText"));
  assert.ok(!gameCardSource.includes("document.body.style.overflow"));
  assert.ok(!gameCardSource.includes('role="dialog"'));
  assert.ok(gameCardSource.split("\n").length < 300);
});

test("GameModal delegates modal chrome to the shared ModalOverlay", () => {
  assert.ok(gameModalSource.includes('export function GameModal({'));
  assert.ok(gameModalSource.includes('from "./ModalOverlay"'));
  assert.ok(gameModalSource.includes("<ModalOverlay"));
  assert.ok(!gameModalSource.includes("createPortal"));
  assert.ok(!gameModalSource.includes("document.body.style.overflow"));
  assert.ok(!gameModalSource.includes("onKeyUp"));
  assert.ok(gameModalSource.includes('from "./GamePriceText"'));
  assert.ok(gameModalSource.includes("saveDate"));
  assert.ok(gameModalSource.includes("blacklist"));
  assert.ok(gameModalSource.includes("formatDateWithYear"));
  assert.ok(gameModalSource.includes("ReleaseCountdown"));
  assert.ok(gameModalSource.includes("formatPlaytime"));
  assert.ok(gameModalSource.includes("steamAppUrl"));
});

test("ModalOverlay owns the portal, escape handling, scroll lock and focus trap", () => {
  const overlaySource = read("components/ModalOverlay.tsx");
  const shellSource = read("components/ModalShell.tsx");
  assert.ok(overlaySource.includes("export function ModalOverlay"));
  assert.ok(overlaySource.includes("createPortal"));
  assert.ok(overlaySource.includes("document.body"));
  assert.ok(overlaySource.includes('role="dialog"'));
  assert.ok(overlaySource.includes('aria-modal="true"'));
  assert.ok(overlaySource.includes('addEventListener("keydown", onKeyDown)'));
  assert.ok(overlaySource.includes('removeEventListener("keydown", onKeyDown)'));
  assert.ok(overlaySource.includes('document.body.style.overflow = "hidden"'));
  assert.ok(overlaySource.includes("FOCUSABLE_SELECTOR"));
  assert.ok(overlaySource.includes("if (e.target === e.currentTarget) close();"));
  assert.ok(shellSource.includes('from "./ModalOverlay"'));
  assert.ok(!shellSource.includes("createPortal"));
  assert.ok(!shellSource.includes("onKeyUp"));
});

test("GamePriceText keeps the discount and library-suppression rules", () => {
  assert.ok(priceSource.includes("export function PriceText"));
  assert.ok(priceSource.includes("discount_percent"));
  assert.ok(priceSource.includes("final_formatted"));
  assert.ok(priceSource.includes("initial_formatted"));
  assert.ok(priceSource.includes('formatTemplate(t("calendar.discount"), { percent: discount })'));
  assert.ok(priceSource.includes('game.sources.includes("library")'));
});

test("GameCardShell deduplicates anchor, media and badge boilerplate", () => {
  assert.ok(shellSource.includes("export function GameCardShell"));
  assert.ok(shellSource.includes("data-external={external}"));
  assert.ok(shellSource.includes("{...dragProps}"));
  assert.ok(shellSource.includes("onClick={onActivate}"));
  assert.ok(shellSource.includes("export function GameCardMedia"));
  assert.ok(shellSource.includes("proxyImageUrl(game.headerImage)"));
  assert.ok(shellSource.includes('style={{ objectFit: "cover" }}'));
  assert.ok(shellSource.includes("export function SourceBadgeList"));
  assert.ok(shellSource.includes("key={badge.key}"));
  assert.ok(shellSource.includes("export function buildSourceBadges"));
  assert.ok(shellSource.includes("calendar.sourceLibrary"));
  assert.ok(shellSource.includes("calendar.sourceWishlist"));
});

test("card variant markup and calendar interactions are preserved", () => {
  for (const fragment of [
    "release-game-card group rounded",
    "compact-game-card group rounded",
    "calendar-game-card group rounded",
    "release-game-image",
    "release-game-image-empty w-full h-full bg-zinc-200 dark:bg-zinc-800",
    "compact-game-media bg-zinc-200 dark:bg-zinc-800",
    "calendar-game-media bg-zinc-200 dark:bg-zinc-800",
    "release-game-info",
    "compact-game-info",
    "calendar-game-info",
    "calendar-card-remove",
    "release-game-countdown",
    "release-game-badges",
    "calendar-game-badges",
  ]) {
    assert.ok(gameCardSource.includes(fragment), `missing markup: ${fragment}`);
  }
  assert.ok(gameCardSource.includes("DRAG_MIME"));
  assert.ok(gameCardSource.includes("consumeDropHandled"));
  assert.ok(
    removeHookSource.includes('method: "DELETE"'),
    "the DELETE flow must live in the removal hook"
  );
  assert.ok(removeHookSource.includes("router.refresh()"), "the hook must refresh on success");
  assert.ok(
    !gameCardSource.includes('fetch("/api/release-date"'),
    "the raw DELETE fetch must live in the hook"
  );
  // Manual calendar entries are recognised by their date source, not a marker flag.
  assert.ok(gameCardSource.includes('game.dateSource === "manual"'));
  assert.ok(gameCardSource.includes('game.dateSource !== "manual"'));
  assert.ok(!gameCardSource.includes("fromEarlyAccess"));
});

test("existing consumers keep importing the unchanged GameCard API", () => {
  for (const consumer of [
    "components/CalendarGrid.tsx",
    "components/HistoryView.tsx",
    "components/ReleaseDateList.tsx",
    "components/WishlistDiscountsModal.tsx",
    "components/UpcomingSection.tsx",
  ]) {
    assert.ok(read(consumer).includes("import { GameCard }"), `${consumer} import`);
  }
});