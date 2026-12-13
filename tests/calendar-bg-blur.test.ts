import test, { after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register(new URL("./ts-extension-resolver.mjs", import.meta.url).href, import.meta.url);

const {
  CALENDAR_BG_BLUR_DEFAULT_PCT,
  CALENDAR_BG_BLUR_MAX_PCT,
  CALENDAR_BG_BLUR_MIN_PCT,
  CALENDAR_BG_BLUR_OPTIONS_PCT,
  CALENDAR_BG_BLUR_STEP_PCT,
  calendarBgBlurScaleFactor,
  formatCalendarBgBlurPct,
  normalizeCalendarBgBlurPct,
  resolveCalendarBgBlurPct,
} = await import("../lib/calendar-bg-blur.ts");

const tempDir = mkdtempSync(path.join(os.tmpdir(), "steam-calendar-bg-blur-"));
const dbPath = path.join(tempDir, "bg-blur.sqlite");
const steamId = "76561197960287932";

// Seed a database with the pre-feature schema: user_settings without calendar_bg_blur.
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
      calendar_card_scale INTEGER,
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
const appHeaderSource = readFileSync(
  new URL("../components/AppHeader.tsx", import.meta.url),
  "utf8"
);
const settingsPageSource = readFileSync(
  new URL("../app/settings/page.tsx", import.meta.url),
  "utf8"
);
const routeSource = readFileSync(
  new URL("../app/auth/calendar-bg/route.ts", import.meta.url),
  "utf8"
);
const savedTargetsSource = readFileSync(
  new URL("../lib/saved-targets.ts", import.meta.url),
  "utf8"
);

test("blur options cover -100% to +100% in 10% steps around the current-blur default", () => {
  assert.equal(CALENDAR_BG_BLUR_MIN_PCT, -100);
  assert.equal(CALENDAR_BG_BLUR_MAX_PCT, 100);
  assert.equal(CALENDAR_BG_BLUR_STEP_PCT, 10);
  assert.equal(CALENDAR_BG_BLUR_DEFAULT_PCT, 0);
  assert.deepEqual(CALENDAR_BG_BLUR_OPTIONS_PCT, [
    -100, -90, -80, -70, -60, -50, -40, -30, -20, -10, 0,
    10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
  ]);
});

test("blur normalization accepts only in-range multiples of ten", () => {
  for (const valid of CALENDAR_BG_BLUR_OPTIONS_PCT) {
    assert.equal(normalizeCalendarBgBlurPct(valid), valid);
    assert.equal(normalizeCalendarBgBlurPct(String(valid)), valid);
  }
  for (const invalid of [-110, -105, -5, 5, 15, 105, 110, 20.5, Number.NaN, "", "abc", null, undefined]) {
    assert.equal(normalizeCalendarBgBlurPct(invalid), undefined, `invalid: ${String(invalid)}`);
  }
});

test("blur resolution falls back to the 0% default", () => {
  assert.equal(resolveCalendarBgBlurPct(undefined), CALENDAR_BG_BLUR_DEFAULT_PCT);
  assert.equal(resolveCalendarBgBlurPct(null), CALENDAR_BG_BLUR_DEFAULT_PCT);
  assert.equal(resolveCalendarBgBlurPct(15), CALENDAR_BG_BLUR_DEFAULT_PCT);
  assert.equal(resolveCalendarBgBlurPct(-100), -100);
  assert.equal(resolveCalendarBgBlurPct(100), 100);
});

test("blur formatting and CSS factor stay exact", () => {
  assert.equal(formatCalendarBgBlurPct(0), "0%");
  assert.equal(formatCalendarBgBlurPct(30), "+30%");
  assert.equal(formatCalendarBgBlurPct(-100), "-100%");
  assert.equal(formatCalendarBgBlurPct(100), "+100%");
  assert.equal(calendarBgBlurScaleFactor(0), "1");
  assert.equal(calendarBgBlurScaleFactor(-100), "0");
  assert.equal(calendarBgBlurScaleFactor(100), "2");
  assert.equal(calendarBgBlurScaleFactor(-70), "0.3");
  assert.equal(calendarBgBlurScaleFactor(30), "1.3");
});

test("legacy user_settings gains the calendar_bg_blur column on open", async () => {
  const db = await getDb();
  assert.ok(db, "database should open");
  const columns = db.prepare("PRAGMA table_info(user_settings)").all() as { name: string }[];
  assert.ok(
    columns.some((column) => column.name === "calendar_bg_blur"),
    "calendar_bg_blur column should be added"
  );
  const row = (await getStatementRow(
    "SELECT steam_id, experimental_calendar_bg, calendar_card_scale FROM user_settings WHERE steam_id = ?",
    steamId
  )) as
    | { steam_id: string; experimental_calendar_bg: number; calendar_card_scale: number | null }
    | undefined;
  assert.ok(row, "existing user_settings row should survive the migration");
  assert.equal(row.experimental_calendar_bg, 1);
  assert.equal(row.calendar_card_scale, null);
});

test("blur preferences round-trip through the database", async () => {
  const initial = await authStore.getUserPreferences(steamId);
  assert.equal(initial?.calendarBgBlurPct, undefined);

  assert.equal(await authStore.saveUserCalendarBgBlur(steamId, -100), true);
  let prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarBgBlurPct, -100);
  assert.equal(prefs?.experimentalCalendarBg, true);

  assert.equal(await authStore.saveUserCalendarBgBlur(steamId, 15), false);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarBgBlurPct, -100);

  assert.equal(await authStore.saveUserCalendarBgBlur(steamId, 100), true);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarBgBlurPct, 100);

  const db = await getDb();
  assert.ok(db, "database should open");
  db.prepare("UPDATE user_settings SET calendar_bg_blur = 15 WHERE steam_id = ?").run(steamId);
  prefs = await authStore.getUserPreferences(steamId);
  assert.equal(prefs?.calendarBgBlurPct, undefined);
});

test("streamed app header applies the resolved blur scale via the root style override", () => {
  assert.match(appHeaderSource, /resolveCalendarBgBlurPct\(prefs\?\.calendarBgBlurPct\)/);
  assert.ok(appHeaderSource.includes("calendarBgBlurScaleFactor("));
  assert.ok(
    appHeaderSource.includes(
      ":root{--calendar-card-scale:${cardScale};--calendar-bg-blur-scale:${bgBlurScale}}"
    )
  );
});

test("globals drive the background blur from the overridable scale variable", () => {
  assert.match(globalsSource, /--calendar-bg-blur-scale: 1;/);
  assert.match(
    globalsSource,
    /filter: blur\(calc\(28px \* var\(--calendar-bg-blur-scale, 1\)\)\) saturate\(1\.05\);/
  );
});

test("settings page embeds the blur dropdown in the calendar background card form", () => {
  assert.ok(settingsPageSource.includes('name="blur"'));
  assert.match(
    settingsPageSource,
    /<select[\s\S]*?id="calendarBgBlur"[\s\S]*?name="blur"[\s\S]*?className="settings-control"/
  );
  assert.ok(settingsPageSource.includes("CALENDAR_BG_BLUR_OPTIONS_PCT.map"));
  assert.ok(settingsPageSource.includes('t("settings.calendarBgBlur.defaultOption")'));
  assert.ok(settingsPageSource.includes('t("settings.calendarBgBlur.field")'));
  assert.ok(!settingsPageSource.includes('action="/auth/calendar-bg-blur"'));
  assert.ok(!settingsPageSource.includes('savedTarget === "calendar-bg-blur"'));
  const bgFormIndex = settingsPageSource.indexOf('<form action="/auth/calendar-bg" method="post">');
  const selectIndex = settingsPageSource.indexOf('id="calendarBgBlur"');
  const saveIndex = settingsPageSource.indexOf('t("settings.experimentalCalendarBg.save")');
  assert.ok(bgFormIndex >= 0 && bgFormIndex < selectIndex, "select lives inside the background form");
  assert.ok(selectIndex < saveIndex, "select precedes the shared save button");
  const checkboxIndex = settingsPageSource.indexOf('name="enabled"');
  assert.ok(checkboxIndex < selectIndex, "select follows the enable checkbox");
});

test("background route saves the toggle and the blur percentage together", () => {
  assert.ok(routeSource.includes('form.get("enabled") === "1"'));
  assert.ok(routeSource.includes('normalizeCalendarBgBlurPct(form.get("blur"))'));
  assert.ok(routeSource.includes("saveUserExperimentalCalendarBg(session.steamId, enabled)"));
  assert.ok(routeSource.includes("saveUserCalendarBgBlur(session.steamId, blurPct)"));
  assert.ok(routeSource.includes('target.search = "?saved=calendar-bg"'));
});

test("saved targets whitelist keeps only the shared calendar-bg target", () => {
  assert.ok(savedTargetsSource.includes('"calendar-bg"'));
  assert.ok(!savedTargetsSource.includes('"calendar-bg-blur"'));
});

test("both dictionaries carry the calendar background blur strings", () => {
  for (const lang of ["ru", "en"]) {
    const dictionary = JSON.parse(
      readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), "utf8")
    ) as Record<string, unknown>;
    for (const key of [
      "settings.calendarBgBlur.field",
      "settings.calendarBgBlur.defaultOption",
    ]) {
      assert.ok(typeof dictionary[key] === "string" && dictionary[key], `${lang}: ${key}`);
    }
    assert.ok(!("settings.calendarBgBlur.label" in dictionary), `${lang}: label key removed`);
    assert.ok(!("settings.calendarBgBlur.save" in dictionary), `${lang}: save key removed`);
  }
});

after(() => {
  rmSync(tempDir, { recursive: true, force: true });
});