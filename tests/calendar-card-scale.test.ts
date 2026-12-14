import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const {
  CALENDAR_CARD_SCALE_BASELINE_PCT,
  CALENDAR_CARD_SCALE_DEFAULT_PCT,
  CALENDAR_CARD_SCALE_MAX_PCT,
  CALENDAR_CARD_SCALE_MIN_PCT,
  CALENDAR_CARD_SCALE_OPTIONS_PCT,
  CALENDAR_CARD_SCALE_STEP_PCT,
  calendarCardScaleFactor,
  formatCalendarCardScalePct,
  normalizeCalendarCardScalePct,
  resolveCalendarCardScalePct,
} = await import("../lib/calendar-card-scale.ts");

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-card-scale-"));
const dbPath = path.join(tempDir, "card-scale.sqlite");
const steamId = "76561197960287931";

// Seed a database with the pre-feature schema: user_settings without calendar_card_scale.
{
  const seed = new DatabaseSync(dbPath);
  seed.exec(`
    CREATE TABLE users (
      steam_id TEXT PRIMARY KEY,
      display_name TEXT,
      avatar TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE user_settings (
      steam_id TEXT PRIMARY KEY REFERENCES users(steam_id) ON DELETE CASCADE,
      steam_api_key_cipher TEXT,
      store_cc TEXT,
      calendar_view TEXT,
      lang TEXT,
      experimental_calendar_bg INTEGER,
      updated_at INTEGER NOT NULL
    );
    INSERT INTO users (steam_id, created_at, updated_at) VALUES ('${steamId}', 1, 1);
    INSERT INTO user_settings (steam_id, experimental_calendar_bg, updated_at)
      VALUES ('${steamId}', 1, 2);
  `);
  seed.close();
}

process.env.DB_SQLITE_PATH = dbPath;
process.env.DB_ENCRYPTION_KEY = "0123456789abcdef".repeat(4);

const { getDb, getStatementRow } = await import("../lib/sqlite.ts");
const authStore = await import("../lib/auth-store.ts");

const globalsSource = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const layoutSource = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
const appHeaderSource = readFileSync(
  new URL("../components/AppHeader.tsx", import.meta.url),
  "utf8"
);
const settingsPageSource = readFileSync(
  new URL("../app/settings/page.tsx", import.meta.url),
  "utf8"
);
const routeSource = readFileSync(
  new URL("../app/auth/calendar-card-scale/route.ts", import.meta.url),
  "utf8"
);

test("card scale options cover -40% to +100% in 10% steps around the default", () => {
  assert.equal(CALENDAR_CARD_SCALE_MIN_PCT, -40);
  assert.equal(CALENDAR_CARD_SCALE_MAX_PCT, 100);
  assert.equal(CALENDAR_CARD_SCALE_STEP_PCT, 10);
  assert.equal(CALENDAR_CARD_SCALE_DEFAULT_PCT, 0);
  assert.equal(CALENDAR_CARD_SCALE_BASELINE_PCT, 20);
  assert.deepEqual(CALENDAR_CARD_SCALE_OPTIONS_PCT, [
    -40, -30, -20, -10, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
  ]);
});

test("card scale normalization accepts only in-range multiples of ten", () => {
  for (const valid of [-40, -30, -20, -10, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
    assert.equal(normalizeCalendarCardScalePct(valid), valid);
    assert.equal(normalizeCalendarCardScalePct(String(valid)), valid);
  }
  for (const invalid of [-50, -45, 15, 105, 110, 20.5, Number.NaN, "", "abc", null, undefined]) {
    assert.equal(normalizeCalendarCardScalePct(invalid), undefined, `invalid: ${String(invalid)}`);
  }
});

test("card scale resolution falls back to the 0% default", () => {
  assert.equal(resolveCalendarCardScalePct(undefined), CALENDAR_CARD_SCALE_DEFAULT_PCT);
  assert.equal(resolveCalendarCardScalePct(null), CALENDAR_CARD_SCALE_DEFAULT_PCT);
  assert.equal(resolveCalendarCardScalePct(15), CALENDAR_CARD_SCALE_DEFAULT_PCT);
  assert.equal(resolveCalendarCardScalePct(-40), -40);
  assert.equal(resolveCalendarCardScalePct(100), 100);
});

test("card scale formatting and CSS factor stay exact", () => {
  assert.equal(formatCalendarCardScalePct(20), "+20%");
  assert.equal(formatCalendarCardScalePct(0), "0%");
  assert.equal(formatCalendarCardScalePct(-40), "-40%");
  assert.equal(formatCalendarCardScalePct(100), "+100%");
  assert.equal(calendarCardScaleFactor(0), "1.2");
  assert.equal(calendarCardScaleFactor(20), "1.4");
  assert.equal(calendarCardScaleFactor(-40), "0.8");
  assert.equal(calendarCardScaleFactor(100), "2.2");
});

test("legacy user_settings gains the calendar_card_scale column on open", async () => {
  const db = await getDb();
  assert.ok(db, "database should open");
  const columns = db.prepare("PRAGMA table_info(user_settings)").all() as { name: string }[];
  assert.ok(
    columns.some((column) => column.name === "calendar_card_scale"),
    "calendar_card_scale column should be added"
  );
  const row = (await getStatementRow(
    "SELECT steam_id, experimental_calendar_bg FROM user_settings WHERE steam_id = ?",
    steamId
  )) as { steam_id: string; experimental_calendar_bg: number } | undefined;
  assert.ok(row, "existing user_settings row should survive the migration");
  assert.equal(row.experimental_calendar_bg, 1);
});

test("card scale preferences round-trip through the database", async () => {
  const initial = await authStore.getUserPreferences(steamId);
  assert.equal(initial?.calendarCardScalePct, undefined);

  assert.equal(await authStore.saveUserCalendarCardScale(steamId, -40), true);
  let prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarCardScalePct, -40);
  assert.equal(prefs?.experimentalCalendarBg, true);

  assert.equal(await authStore.saveUserCalendarCardScale(steamId, 15), false);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarCardScalePct, -40);

  assert.equal(await authStore.saveUserCalendarCardScale(steamId, 100), true);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarCardScalePct, 100);

  const db = await getDb();
  assert.ok(db, "database should open");
  db.prepare("UPDATE user_settings SET calendar_card_scale = 15 WHERE steam_id = ?").run(steamId);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarCardScalePct, undefined);
});

test("streamed app header applies the resolved scale via a root style override", () => {
  assert.match(appHeaderSource, /resolveCalendarCardScalePct\(prefs\?\.calendarCardScalePct\)/);
  assert.ok(appHeaderSource.includes("calendarCardScaleFactor("));
  assert.ok(
    appHeaderSource.includes(
      ":root{--calendar-card-scale:${cardScale};--calendar-bg-blur-scale:${bgBlurScale}}"
    )
  );
  assert.ok(!/style=\{cardScaleStyle\}/.test(layoutSource));
});

test("globals drive card sizing from the overridable scale variable", () => {
  assert.match(globalsSource, /--calendar-card-scale: 1\.2;/);
  assert.match(
    globalsSource,
    /--calendar-row-card-min: calc\(4rem \* 1\.25 \* 1\.1 \* var\(--calendar-card-scale\)\);/
  );
});

test("settings page offers the scale dropdown with the card-scale save target", () => {
  assert.ok(settingsPageSource.includes('name="scale"'));
  assert.match(
    settingsPageSource,
    /<select[\s\S]*?id="calendarCardScale"[\s\S]*?name="scale"[\s\S]*?className="settings-control"/
  );
  assert.ok(settingsPageSource.includes('action="/auth/calendar-card-scale"'));
  assert.ok(settingsPageSource.includes('"card-scale"'));
  assert.ok(settingsPageSource.includes('savedTarget === "card-scale"'));
  assert.ok(settingsPageSource.includes("CALENDAR_CARD_SCALE_OPTIONS_PCT.map"));
  assert.ok(settingsPageSource.includes('t("settings.cardScale.defaultOption")'));
});

test("scale route validates input and returns to settings with the applied badge", () => {
  assert.ok(routeSource.includes('normalizeCalendarCardScalePct(form.get("scale"))'));
  assert.ok(routeSource.includes("saveUserCalendarCardScale(session.steamId, pct)"));
  assert.ok(routeSource.includes('saved ? "card-scale" : "card-scale-failed"'));
});

test("both dictionaries carry the card scale strings", () => {
  for (const lang of ["ru", "en"]) {
    const dictionary = JSON.parse(
      readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), "utf8")
    ) as Record<string, unknown>;
    for (const key of [
      "settings.cardScale.label",
      "settings.cardScale.help",
      "settings.cardScale.defaultOption",
      "settings.cardScale.current",
      "settings.cardScale.save",
    ]) {
      assert.ok(typeof dictionary[key] === "string" && dictionary[key], `${lang}: ${key}`);
    }
  }
});

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});