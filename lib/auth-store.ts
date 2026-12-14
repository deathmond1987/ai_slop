import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cache } from "react";
import { deleteCacheByExactOrPrefix } from "./cache-store";
import { logDebug, sanitizeDebugError } from "./debug";
import { UPCOMING_CACHE_PREFIX } from "./aggregate-cache";
import {
  OWNED_CACHE_PREFIX,
  STEAM_PROFILE_CACHE_PREFIX,
} from "./steam-core";
import { WISHLIST_CACHE_PREFIX } from "./wishlist-cache-core";
import { earlyAccessOwnedCachePrefix } from "./early-access-core.ts";
import { getStatementRow, runStatement, withTransaction } from "./sqlite";
import { normalizeCalendarBgBlurPct } from "./calendar-bg-blur";
import { normalizeCalendarCardScalePct } from "./calendar-card-scale";
import { normalizeTzOffsetMinutes } from "./release-time-core";
import { normalizeSteamStoreCc } from "./store-cc";
import type { IdentifiedSession, Lang } from "./types";

const SESSION_SECRET_KEY = "session_secret";
// Effectively never: sessions live until logout or a database reset.
const SESSION_TTL_MS = 100 * 365 * 24 * 60 * 60 * 1000;
const LEGACY_SECRET_FILE = path.join(process.cwd(), ".session-secret.local");
const CIPHER_SALT = "steam-calendar:settings:v1";

let cachedSessionSecret: string | undefined;
let cachedEncryptionKey: Buffer | undefined;
let encryptionKeyCandidatesPromise: Promise<EncryptionKeyCandidate[]> | undefined;

const GET_APP_SETTING_SQL = "SELECT value FROM app_settings WHERE key = ?";
const UPSERT_APP_SETTING_SQL = `INSERT INTO app_settings (key, value, updated_at)
 VALUES (?, ?, ?)
 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

const UPSERT_USER_SQL = `INSERT INTO users (steam_id, display_name, avatar, created_at, updated_at)
 VALUES (?, ?, ?, ?, ?)
 ON CONFLICT(steam_id) DO UPDATE SET
   display_name = COALESCE(excluded.display_name, users.display_name),
   avatar = COALESCE(excluded.avatar, users.avatar),
   updated_at = excluded.updated_at`;

const INSERT_USER_SETTINGS_SQL = `INSERT INTO user_settings (steam_id, updated_at)
 VALUES (?, ?)
 ON CONFLICT(steam_id) DO NOTHING`;

const UPDATE_USER_SETTINGS_SQL = `UPDATE user_settings
  SET steam_api_key_cipher = ?, store_cc = ?, proxy_url_cipher = ?, updated_at = ?
  WHERE steam_id = ?`;

const GET_USER_SQL = `SELECT u.steam_id, u.display_name, u.avatar,
  us.steam_api_key_cipher, us.store_cc, us.proxy_url_cipher,
  us.calendar_view, us.lang,
  us.experimental_calendar_bg, us.calendar_card_scale, us.calendar_bg_blur, us.tz_offset_minutes
  FROM users u
  LEFT JOIN user_settings us ON us.steam_id = u.steam_id
  WHERE u.steam_id = ?`;

const INSERT_SESSION_SQL = `INSERT INTO sessions (token_hash, steam_id, expires_at, created_at, last_seen_at)
 VALUES (?, ?, ?, ?, ?)`;

const SELECT_SESSION_SQL = "SELECT steam_id FROM sessions WHERE token_hash = ? AND expires_at > ?";
const TOUCH_SESSION_SQL = "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ? AND expires_at > ?";
const DELETE_SESSION_SQL = "DELETE FROM sessions WHERE token_hash = ?";
const PURGE_SESSIONS_SQL = "DELETE FROM sessions WHERE expires_at <= ?";
const UPDATE_CALENDAR_VIEW_SQL = "UPDATE user_settings SET calendar_view = ?, updated_at = ? WHERE steam_id = ?";
const UPDATE_CALENDAR_BG_SQL = "UPDATE user_settings SET experimental_calendar_bg = ?, updated_at = ? WHERE steam_id = ?";
const UPDATE_CALENDAR_CARD_SCALE_SQL = "UPDATE user_settings SET calendar_card_scale = ?, updated_at = ? WHERE steam_id = ?";
const UPDATE_CALENDAR_BG_BLUR_SQL = "UPDATE user_settings SET calendar_bg_blur = ?, updated_at = ? WHERE steam_id = ?";
const UPDATE_TZ_OFFSET_SQL = "UPDATE user_settings SET tz_offset_minutes = ?, updated_at = ? WHERE steam_id = ?";
const UPDATE_LANG_SQL = "UPDATE user_settings SET lang = ?, updated_at = ? WHERE steam_id = ?";
const SELECT_FEED_CIPHER_SQL = `SELECT token_cipher FROM calendar_feeds
 WHERE steam_id = ?
 ORDER BY updated_at DESC
 LIMIT 1`;
const SELECT_FEED_STEAM_SQL = "SELECT steam_id FROM calendar_feeds WHERE token_hash = ?";
const DELETE_FEED_SQL = "DELETE FROM calendar_feeds WHERE steam_id = ?";
const INSERT_FEED_SQL = `INSERT INTO calendar_feeds (token_hash, steam_id, token_cipher, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?)`;

const SELECT_HP_CIPHER_SQL = `SELECT token_cipher FROM homepage_api_tokens
  WHERE steam_id = ?
  ORDER BY updated_at DESC
  LIMIT 1`;
const SELECT_HP_STEAM_SQL = "SELECT steam_id FROM homepage_api_tokens WHERE token_hash = ?";
const DELETE_HP_SQL = "DELETE FROM homepage_api_tokens WHERE steam_id = ?";
const INSERT_HP_SQL = `INSERT INTO homepage_api_tokens (token_hash, steam_id, token_cipher, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?)`;

export interface ProfileInput {
  steamId: string;
  displayName?: string;
  avatar?: string;
}

export interface UserSettingsUpdate {
  steamApiKey?: string | null;
  storeCc?: string | null;
  proxyUrl?: string | null;
}

export interface UserPreferences {
  calendarView?: "grid" | "list" | "history";
  lang?: Lang;
  experimentalCalendarBg?: boolean;
  calendarCardScalePct?: number;
  calendarBgBlurPct?: number;
  /** Fixed UTC offset in minutes; null means "auto" (browser zone cookie). */
  tzOffsetMinutes?: number | null;
}

interface UserRow {
  steam_id?: string;
  display_name?: string | null;
  avatar?: string | null;
  steam_api_key_cipher?: string | null;
  store_cc?: string | null;
  proxy_url_cipher?: string | null;
  calendar_view?: string | null;
  lang?: string | null;
  experimental_calendar_bg?: number | null;
  calendar_card_scale?: number | null;
  calendar_bg_blur?: number | null;
  tz_offset_minutes?: number | null;
}

interface SessionTokenRow {
  steam_id?: string;
}

interface FeedCipherRow {
  token_cipher?: string;
}

interface SettingValueRow {
  value?: string;
}

interface EncryptionKeyCandidate {
  source: string;
  key: Buffer;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function readLocalSecret(): string | undefined {
  try {
    if (existsSync(LEGACY_SECRET_FILE)) {
      const existing = readFileSync(LEGACY_SECRET_FILE, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
  } catch (error) {
    logDebug("authStore.readLocalSecret.failed", {
      path: LEGACY_SECRET_FILE,
      error: sanitizeDebugError(error),
    });
    return undefined;
  }
  return undefined;
}

function writeLocalSecret(secret: string): void {
  try {
    writeFileSync(LEGACY_SECRET_FILE, `${secret}\n`, { mode: 0o600 });
  } catch (error) {
    logDebug("authStore.writeLocalSecret.failed", {
      path: LEGACY_SECRET_FILE,
      error: sanitizeDebugError(error),
    });
    return;
  }
}

async function getAppSetting(key: string): Promise<string | undefined> {
  const row = await getStatementRow<SettingValueRow>(GET_APP_SETTING_SQL, key);
  if (!row || typeof row.value !== "string") return undefined;
  return row.value;
}

async function setAppSetting(key: string, value: string): Promise<boolean> {
  return runStatement(UPSERT_APP_SETTING_SQL, key, value, Date.now());
}

export async function getOrCreateSessionSecret(): Promise<string> {
  if (cachedSessionSecret) return cachedSessionSecret;

  const fromDb = await getAppSetting(SESSION_SECRET_KEY);
  if (fromDb) {
    cachedSessionSecret = fromDb;
    logDebug("authStore.sessionSecret.source", { source: "db" });
    return cachedSessionSecret;
  }

  const candidates = [
    { source: "env" as const, value: process.env.SESSION_PASSWORD },
    { source: "local-file" as const, value: readLocalSecret() },
  ];
  for (const candidate of candidates) {
    if (!candidate.value) continue;
    cachedSessionSecret = candidate.value;
    const saved = await setAppSetting(SESSION_SECRET_KEY, candidate.value);
    logDebug("authStore.sessionSecret.source", { source: candidate.source, savedToDb: saved });
    return cachedSessionSecret;
  }

  const generated = randomBytes(32).toString("hex");
  cachedSessionSecret = generated;
  const saved = await setAppSetting(SESSION_SECRET_KEY, generated);
  if (!saved) writeLocalSecret(generated);
  logDebug("authStore.sessionSecret.source", {
    source: "generated",
    savedToDb: saved,
    savedToLocalFile: !saved,
  });
  return cachedSessionSecret;
}

function normalizeEncryptionKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, "hex");
  }
  return scryptSync(rawKey, Buffer.from(CIPHER_SALT, "utf8"), 32);
}

function scryptEncryptionKeyFromSeed(rawSeed: string): Buffer {
  return scryptSync(rawSeed, Buffer.from(CIPHER_SALT, "utf8"), 32);
}

function encryptionKeyCandidatesForSeed(rawSeed: string, source: string): EncryptionKeyCandidate[] {
  const candidates: EncryptionKeyCandidate[] = [
    { source: `${source}-scrypt`, key: scryptEncryptionKeyFromSeed(rawSeed) },
  ];

  if (/^[0-9a-fA-F]{64}$/.test(rawSeed)) {
    candidates.push({ source: `${source}-hex`, key: normalizeEncryptionKey(rawSeed) });
  }

  return candidates;
}

function resetEncryptionKeyCaches(): void {
  cachedSessionSecret = undefined;
  cachedEncryptionKey = undefined;
  encryptionKeyCandidatesPromise = undefined;
}

async function getEncryptionKey(): Promise<Buffer> {
  if (cachedEncryptionKey) return cachedEncryptionKey;

  const envKey = process.env.DB_ENCRYPTION_KEY;
  if (envKey) {
    cachedEncryptionKey = normalizeEncryptionKey(envKey);
    logDebug("authStore.encryptionKey.source", { source: "env" });
    return cachedEncryptionKey;
  }

  cachedEncryptionKey = scryptEncryptionKeyFromSeed(await getOrCreateSessionSecret());
  logDebug("authStore.encryptionKey.source", { source: "session-secret-scrypt" });
  return cachedEncryptionKey;
}

function dedupeEncryptionKeyCandidates(candidates: EncryptionKeyCandidate[]): EncryptionKeyCandidate[] {
  const seen = new Set<string>();
  const unique: EncryptionKeyCandidate[] = [];

  for (const candidate of candidates) {
    const id = candidate.key.toString("hex");
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(candidate);
  }

  return unique;
}

async function getEncryptionKeyCandidates(): Promise<EncryptionKeyCandidate[]> {
  if (encryptionKeyCandidatesPromise) return encryptionKeyCandidatesPromise;

  encryptionKeyCandidatesPromise = (async () => {
    const candidates: EncryptionKeyCandidate[] = [];
    const envKey = process.env.DB_ENCRYPTION_KEY;

    candidates.push({ source: "primary", key: await getEncryptionKey() });

    if (envKey) {
      candidates.push(...encryptionKeyCandidatesForSeed(envKey, "db-encryption-key-env"));
    }

    const dbSecret = await getAppSetting(SESSION_SECRET_KEY);
    if (dbSecret) {
      candidates.push(...encryptionKeyCandidatesForSeed(dbSecret, "session-secret-db"));
    }

    const envPassword = process.env.SESSION_PASSWORD;
    if (envPassword) {
      candidates.push(...encryptionKeyCandidatesForSeed(envPassword, "session-password-env"));
    }

    const localSecret = readLocalSecret();
    if (localSecret) {
      candidates.push(...encryptionKeyCandidatesForSeed(localSecret, "session-secret-local-file"));
    }

    return dedupeEncryptionKeyCandidates(candidates);
  })();

  return encryptionKeyCandidatesPromise;
}

async function decryptWithKey(
  parts: string[],
  iv: Buffer,
  tag: Buffer,
  encrypted: Buffer,
  key: Buffer
): Promise<string | undefined> {
  if (iv.length !== 12 || tag.length !== 16) return undefined;

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export async function encryptString(value: string): Promise<string> {
  const key = await getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export async function decryptString(value?: string | null): Promise<string | undefined> {
  if (!value || !value.includes(".")) return undefined;

  const parts = value.split(".");
  if (parts.length !== 3) return undefined;

  let iv: Buffer;
  let tag: Buffer;
  let encrypted: Buffer;
  try {
    iv = Buffer.from(parts[0], "base64url");
    tag = Buffer.from(parts[1], "base64url");
    encrypted = Buffer.from(parts[2], "base64url");
  } catch (error) {
    logDebug("authStore.decryptString.invalid_payload", {
      valueLength: value.length,
      error: sanitizeDebugError(error),
    });
    return undefined;
  }

  let attempts = 0;
  const lastError = { error: "" };
  for (const candidate of await getEncryptionKeyCandidates()) {
    attempts++;
    try {
      const decrypted = await decryptWithKey(parts, iv, tag, encrypted, candidate.key);
      if (decrypted !== undefined) {
        logDebug("authStore.decryptString.success", {
          source: candidate.source,
          attempts,
        });
        return decrypted;
      }
    } catch (error) {
      lastError.error = sanitizeDebugError(error);
    }
  }

  resetEncryptionKeyCaches();
  logDebug("authStore.decryptString.failed", {
    valueLength: value.length,
    attempts,
    error: lastError.error || "unknown",
  });
  return undefined;
}

async function ensureUserRow(profile: ProfileInput): Promise<boolean> {
  const now = Date.now();
  return runStatement(
    UPSERT_USER_SQL,
    profile.steamId,
    profile.displayName ?? null,
    profile.avatar ?? null,
    now,
    now
  );
}

export async function saveUserProfile(
  steamId: string,
  profile: Pick<ProfileInput, "displayName" | "avatar">
): Promise<boolean> {
  const now = Date.now();
  return runStatement(
    UPSERT_USER_SQL,
    steamId,
    profile.displayName ?? null,
    profile.avatar ?? null,
    now,
    now
  );
}

async function ensureUserSettingsRow(steamId: string): Promise<boolean> {
  const userOk = await runStatement(
    UPSERT_USER_SQL,
    steamId,
    null,
    null,
    Date.now(),
    Date.now()
  );
  if (!userOk) return false;
  return runStatement(INSERT_USER_SETTINGS_SQL, steamId, Date.now());
}

async function getUserRow(steamId: string): Promise<UserRow | undefined> {
  return getStatementRow<UserRow>(GET_USER_SQL, steamId);
}

async function readDecryptedSettings(
  row: UserRow
): Promise<{
  apiKey?: string;
  proxyUrl?: string;
  storeCc?: string;
}> {
  const apiKey = await decryptString(row.steam_api_key_cipher);
  return {
    apiKey,
    proxyUrl: await decryptString(row.proxy_url_cipher),
    storeCc: normalizeSteamStoreCc(row.store_cc),
  };
}

async function invalidateUserSteamCaches(steamId: string): Promise<void> {
  await Promise.all([
    deleteCacheByExactOrPrefix(`${UPCOMING_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(`${OWNED_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(`${STEAM_PROFILE_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(`${WISHLIST_CACHE_PREFIX}${steamId}`),
    deleteCacheByExactOrPrefix(earlyAccessOwnedCachePrefix(steamId)),
  ]);
}

export async function saveUserSettings(
  steamId: string,
  updates: UserSettingsUpdate
): Promise<boolean> {
  const currentRow = await getUserRow(steamId);

  const steamApiKeyCipher =
    "steamApiKey" in updates
      ? updates.steamApiKey
        ? await encryptString(updates.steamApiKey)
        : null
      : currentRow?.steam_api_key_cipher ?? null;

  const storeCc =
    "storeCc" in updates
      ? normalizeSteamStoreCc(updates.storeCc)
      : normalizeSteamStoreCc(currentRow?.store_cc);

  const proxyUrlCipher =
    "proxyUrl" in updates
      ? updates.proxyUrl
        ? await encryptString(updates.proxyUrl)
        : null
      : currentRow?.proxy_url_cipher ?? null;

  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;

  const saved = await runStatement(
    UPDATE_USER_SETTINGS_SQL,
    steamApiKeyCipher,
    storeCc ?? null,
    proxyUrlCipher,
    Date.now(),
    steamId
  );

  if (saved) await invalidateUserSteamCaches(steamId);
  return saved;
}

export const getUserPreferences = cache(async (steamId: string): Promise<UserPreferences | undefined> => {
  const row = await getUserRow(steamId);
  if (!row) return undefined;

  return {
    calendarView:
      row.calendar_view === "grid" || row.calendar_view === "list" || row.calendar_view === "history"
        ? row.calendar_view
        : undefined,
    lang: row.lang === "ru" || row.lang === "en" ? row.lang : undefined,
    experimentalCalendarBg: row.experimental_calendar_bg === 1,
    calendarCardScalePct: normalizeCalendarCardScalePct(row.calendar_card_scale),
    calendarBgBlurPct: normalizeCalendarBgBlurPct(row.calendar_bg_blur),
    tzOffsetMinutes: normalizeTzOffsetMinutes(row.tz_offset_minutes),
  };
});

export async function saveUserCalendarView(
  steamId: string,
  calendarView: "grid" | "list" | "history"
): Promise<boolean> {
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_CALENDAR_VIEW_SQL, calendarView, Date.now(), steamId);
}

export async function saveUserExperimentalCalendarBg(
  steamId: string,
  enabled: boolean
): Promise<boolean> {
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_CALENDAR_BG_SQL, enabled ? 1 : 0, Date.now(), steamId);
}

export async function saveUserCalendarCardScale(
  steamId: string,
  pct: number
): Promise<boolean> {
  const normalized = normalizeCalendarCardScalePct(pct);
  if (normalized === undefined) return false;
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_CALENDAR_CARD_SCALE_SQL, normalized, Date.now(), steamId);
}

export async function saveUserCalendarBgBlur(
  steamId: string,
  pct: number
): Promise<boolean> {
  const normalized = normalizeCalendarBgBlurPct(pct);
  if (normalized === undefined) return false;
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_CALENDAR_BG_BLUR_SQL, normalized, Date.now(), steamId);
}

export async function saveUserTzOffset(
  steamId: string,
  minutes: number | null
): Promise<boolean> {
  const normalized = normalizeTzOffsetMinutes(minutes);
  if (minutes !== null && normalized === null) return false;
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_TZ_OFFSET_SQL, normalized, Date.now(), steamId);
}

export async function saveUserLang(steamId: string, lang: Lang): Promise<boolean> {
  const ok = await ensureUserSettingsRow(steamId);
  if (!ok) return false;
  return runStatement(UPDATE_LANG_SQL, lang, Date.now(), steamId);
}

export async function getCalendarFeedToken(steamId: string): Promise<string | undefined> {
  const row = await getStatementRow<FeedCipherRow>(SELECT_FEED_CIPHER_SQL, steamId);
  if (!row?.token_cipher) return undefined;
  return decryptString(row.token_cipher);
}

export async function createCalendarFeedToken(steamId: string): Promise<string | undefined> {
  const ok = await ensureUserRow({ steamId });
  if (!ok) return undefined;

  const token = randomBytes(24).toString("base64url");
  const tokenCipher = await encryptString(token);
  const now = Date.now();

  const inserted = await withTransaction((db) => {
    db.prepare(DELETE_FEED_SQL).run(steamId);
    db.prepare(INSERT_FEED_SQL).run(hashToken(token), steamId, tokenCipher, now, now);
    return true;
  });

  return inserted ? token : undefined;
}

export async function revokeCalendarFeedToken(steamId: string): Promise<boolean> {
  return runStatement(DELETE_FEED_SQL, steamId);
}

export async function getSteamIdFromCalendarFeedToken(token: string): Promise<string | undefined> {
  const row = await getStatementRow<SessionTokenRow>(SELECT_FEED_STEAM_SQL, hashToken(token));
  return row?.steam_id;
}

export async function getHomepageApiToken(steamId: string): Promise<string | undefined> {
  const row = await getStatementRow<FeedCipherRow>(SELECT_HP_CIPHER_SQL, steamId);
  if (!row?.token_cipher) return undefined;
  return decryptString(row.token_cipher);
}

export async function createHomepageApiToken(steamId: string): Promise<string | undefined> {
  const ok = await ensureUserRow({ steamId });
  if (!ok) return undefined;

  const token = randomBytes(24).toString("base64url");
  const tokenCipher = await encryptString(token);
  const now = Date.now();

  const inserted = await withTransaction((db) => {
    db.prepare(DELETE_HP_SQL).run(steamId);
    db.prepare(INSERT_HP_SQL).run(hashToken(token), steamId, tokenCipher, now, now);
    return true;
  });

  return inserted ? token : undefined;
}

export async function revokeHomepageApiToken(steamId: string): Promise<boolean> {
  return runStatement(DELETE_HP_SQL, steamId);
}

export async function getSteamIdFromHomepageApiToken(token: string): Promise<string | undefined> {
  const row = await getStatementRow<SessionTokenRow>(SELECT_HP_STEAM_SQL, hashToken(token));
  return row?.steam_id;
}

export async function getSteamSessionData(
  steamId: string
): Promise<
  (ProfileInput & {
    apiKey?: string;
    storeCc?: string;
    proxyUrl?: string;
  })
  | undefined
> {
  const row = await getUserRow(steamId);
  if (!row?.steam_id) return undefined;

  const settings = await readDecryptedSettings(row);
  return {
    steamId: row.steam_id,
    displayName: row.display_name ?? undefined,
    avatar: row.avatar ?? undefined,
    apiKey: settings.apiKey,
    storeCc: settings.storeCc,
    proxyUrl: settings.proxyUrl,
  };
}

export function identifiedSessionFromProfile(
  data: ProfileInput & {
    apiKey?: string;
    storeCc?: string;
    proxyUrl?: string;
  }
): IdentifiedSession {
  return {
    steamId: data.steamId,
    displayName: data.displayName,
    avatar: data.avatar,
    apiKey: data.apiKey,
    storeCc: data.storeCc,
    proxyUrl: data.proxyUrl,
  };
}

export async function createDbSession(
  profile: ProfileInput
): Promise<string | undefined> {
  const now = Date.now();
  await runStatement(PURGE_SESSIONS_SQL, now);

  const ok = await ensureUserRow(profile);
  if (!ok) return undefined;

  const token = randomBytes(32).toString("base64url");
  const inserted = await runStatement(
    INSERT_SESSION_SQL,
    hashToken(token),
    profile.steamId,
    now + SESSION_TTL_MS,
    now,
    now
  );

  return inserted ? token : undefined;
}

export async function getSteamSessionDataFromToken(
  token: string
): Promise<
  (ProfileInput & {
    apiKey?: string;
    storeCc?: string;
    proxyUrl?: string;
  })
  | undefined
> {
  const tokenHash = hashToken(token);
  const row = await getStatementRow<SessionTokenRow>(SELECT_SESSION_SQL, tokenHash, Date.now());
  if (!row?.steam_id) return undefined;

  const now = Date.now();
  void runStatement(TOUCH_SESSION_SQL, now, now + SESSION_TTL_MS, tokenHash, now);
  return getSteamSessionData(row.steam_id);
}

export async function destroyDbSession(token: string): Promise<boolean> {
  return runStatement(DELETE_SESSION_SQL, hashToken(token));
}
