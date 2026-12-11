import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyManualGameDetails } from "../lib/upcoming-candidates.ts";
import type { UpcomingGame } from "../lib/types.ts";

function manualGame(overrides: Partial<UpcomingGame> = {}): UpcomingGame {
  return {
    appid: 1154030,
    name: "Titan Quest II",
    headerImage: "https://example.com/header.jpg",
    sources: ["library"],
    releaseDate: "2027-01-19",
    dateSource: "manual",
    steamUrl: "https://store.steampowered.com/app/1154030/",
    steamType: "game",
    fromEarlyAccess: true,
    ...overrides,
  };
}

const titanDetails = {
  name: "Titan Quest II",
  type: "Game",
  is_free: false,
  developer: ["Fireflies Interactive"],
  publisher: ["THQ Nordic"],
  header_image: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1154030/header.jpg",
  genres: [
    { description: "Action" },
    { description: "Adventure" },
    { description: "RPG" },
    { description: "" },
  ],
  release_date: { date: "2027 January 19", coming_soon: false },
  price_overview: {
    currency: "KZT",
    final: 1990000,
    initial: 1990000,
    discount_percent: 0,
    final_formatted: "19 900₸",
    initial_formatted: "19 900₸",
  },
};

test("applyManualGameDetails fills store metadata without touching the manual date", () => {
  const game = manualGame({ releaseTs: 123 });
  const next = applyManualGameDetails(game, titanDetails, "KZ");

  assert.equal(next.steamType, "game");
  assert.deepEqual(next.genres, ["Action", "Adventure", "RPG"]);
  assert.equal(next.developer, "Fireflies Interactive");
  assert.equal(next.publisher, "THQ Nordic");
  assert.equal(next.isFree, false);
  assert.equal(next.price?.final_formatted, "19 900₸");
  assert.equal(next.priceCc, "kz");
  assert.equal(next.headerImage, titanDetails.header_image);

  // The manual release data must survive enrichment untouched.
  assert.equal(next.releaseDate, "2027-01-19");
  assert.equal(next.dateSource, "manual");
  assert.equal(next.releaseTs, 123);
  assert.equal(next.fromEarlyAccess, true);
  assert.equal(next.sources[0], "library");

  // The input object is not mutated.
  assert.equal(game.genres, undefined);
  assert.equal(game.developer, undefined);
});

test("applyManualGameDetails returns the same reference when details are missing", () => {
  const game = manualGame();
  assert.equal(applyManualGameDetails(game, null, "KZ"), game);
});

test("applyManualGameDetails keeps removed-type games and caps genres", () => {
  const game = manualGame();
  const next = applyManualGameDetails(
    game,
    {
      type: "Music",
      genres: Array.from({ length: 9 }, (_, i) => ({ description: `Genre ${i}` })),
    },
    null
  );

  // Unlike applyAppDetails, manual entries are never dropped for a removed type.
  assert.equal(next.steamType, "music");
  assert.equal(next.genres?.length, 6);
  assert.equal(next.genres?.[0], "Genre 0");
});

test("applyManualGameDetails keeps priceCc when the store region is unknown", () => {
  const game = manualGame({ priceCc: "US" });
  const next = applyManualGameDetails(game, { price_overview: titanDetails.price_overview }, null);
  assert.equal(next.priceCc, "US");
});

test("calendar feed enriches manual-only games after the manual-date merge", () => {
  const loader = readFileSync(new URL("../lib/calendar-feed-data.ts", import.meta.url), "utf8");
  assert.match(loader, /mergeManualReleaseDates\(collected\.games, manualEntries, tz\)/);
  assert.match(loader, /enrichManualOnlyGames\(session, collected\.games, merged\)/);
});