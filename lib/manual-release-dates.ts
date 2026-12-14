import "server-only";
import { logDebug, sanitizeDebugError } from "./debug";
import { deleteCacheByExactOrPrefix } from "./cache-store";
import { accountStatsCachePrefix } from "./account-stats-core.ts";
import { getEarlyAccessStatusBatch } from "./early-access-getitems";
import {
  MANUAL_RELEASE_DATES_DELETE_ONE_SQL,
  MANUAL_RELEASE_DATES_GET_ONE_SQL,
  MANUAL_RELEASE_DATES_LIST_SQL,
  MANUAL_RELEASE_DATES_UPSERT_SQL,
  isValidReleaseDate,
  isValidReleaseTime,
  realReleaseDateFor,
  type ManualReleaseDateEntry,
} from "./manual-release-dates-core.ts";
import { prepare, runStatement } from "./sqlite";
import { isValidAppid, parseAppid } from "./steam-app.ts";

export async function listManualReleaseDates(steamId: string): Promise<ManualReleaseDateEntry[]> {
  const statement = await prepare(MANUAL_RELEASE_DATES_LIST_SQL);
  if (!statement) return [];
  try {
    const rows = statement.all(steamId) as {
      appid?: unknown;
      release_date?: unknown;
      release_time?: unknown;
      name?: unknown;
      header_image?: unknown;
      created_at?: unknown;
    }[];
    const out: ManualReleaseDateEntry[] = [];
    for (const row of rows) {
      const appid = parseAppid(row.appid);
      if (appid === undefined) continue;
      if (!isValidReleaseDate(row.release_date)) continue;
      out.push({
        appid,
        releaseDate: row.release_date,
        releaseTime: isValidReleaseTime(row.release_time) ? row.release_time : undefined,
        name: typeof row.name === "string" && row.name ? row.name : `Steam App ${appid}`,
        headerImage: typeof row.header_image === "string" && row.header_image ? row.header_image : undefined,
        createdAt: Number(row.created_at) || 0,
      });
    }
    return out;
  } catch (error) {
    logDebug("manualRelease.list.failed", { error: sanitizeDebugError(error) });
    return [];
  }
}

export async function setManualReleaseDate(
  steamId: string,
  entry: {
    appid: number;
    releaseDate: string;
    name?: string;
    headerImage?: string;
    /** String sets the time, null clears it, undefined keeps the stored one. */
    releaseTime?: string | null;
  }
): Promise<boolean> {
  if (!isValidAppid(entry.appid)) return false;
  if (!isValidReleaseDate(entry.releaseDate)) return false;
  let releaseTime = entry.releaseTime;
  if (typeof releaseTime === "string" && !releaseTime.trim()) releaseTime = null;
  if (releaseTime !== undefined && releaseTime !== null && !isValidReleaseTime(releaseTime)) {
    return false;
  }
  if (releaseTime === undefined) {
    const statement = await prepare(MANUAL_RELEASE_DATES_GET_ONE_SQL);
    const existing = statement?.get(steamId, entry.appid) as { release_time?: unknown } | undefined;
    releaseTime = isValidReleaseTime(existing?.release_time) ? existing.release_time : null;
  }
  const name = (entry.name ?? "").trim().slice(0, 300) || `Steam App ${entry.appid}`;
  const headerImage =
    entry.headerImage?.startsWith("https://") ? entry.headerImage.slice(0, 1000) : null;
  const ok = await runStatement(
    MANUAL_RELEASE_DATES_UPSERT_SQL,
    steamId,
    entry.appid,
    entry.releaseDate,
    releaseTime ?? null,
    name,
    headerImage,
    Date.now()
  );
  logDebug("manualRelease.set", {
    appid: entry.appid,
    date: entry.releaseDate,
    time: releaseTime ?? null,
    ok,
  });
  if (ok) {
    await deleteCacheByExactOrPrefix(accountStatsCachePrefix(steamId));
  }
  return ok;
}

export async function removeManualReleaseDate(steamId: string, appid: number): Promise<boolean> {
  if (!isValidAppid(appid)) return false;
  const ok = await runStatement(MANUAL_RELEASE_DATES_DELETE_ONE_SQL, steamId, appid);
  if (ok) {
    await deleteCacheByExactOrPrefix(accountStatsCachePrefix(steamId));
  }
  return ok;
}



/**
 * Manual dates reconciled with Steam: once the real release moment passes,
 * the real release date replaces the manual one (and is persisted), so the
 * card moves to the actual date instead of staying on the user's estimate.
 * Manual shifts hold while the real release is still in the future.
 */
export async function reconcileManualReleaseDates(
  steamId: string,
  storeCc: string
): Promise<ManualReleaseDateEntry[]> {
  const entries = await listManualReleaseDates(steamId);
  if (entries.length === 0) return entries;

  let statuses: Awaited<ReturnType<typeof getEarlyAccessStatusBatch>>;
  try {
    statuses = await getEarlyAccessStatusBatch(
      entries.map((entry) => entry.appid),
      storeCc
    );
  } catch (error) {
    logDebug("manualRelease.reconcile.statuses_failed", { error: sanitizeDebugError(error) });
    return entries;
  }

  const nowTs = Date.now() / 1000;
  const out: ManualReleaseDateEntry[] = [];
  let updated = 0;
  for (const entry of entries) {
    const real = realReleaseDateFor(statuses.get(entry.appid), nowTs);
    if (real && real !== entry.releaseDate) {
      const ok = await setManualReleaseDate(steamId, {
        appid: entry.appid,
        releaseDate: real,
        name: entry.name,
        headerImage: entry.headerImage,
        // The real release owns the date now; a hand-picked time goes with it.
        releaseTime: null,
      });
      if (!ok) {
        out.push(entry);
        continue;
      }
      updated += 1;
      out.push({ ...entry, releaseDate: real, releaseTime: undefined });
      continue;
    }
    out.push(entry);
  }

  if (updated > 0) {
    logDebug("manualRelease.reconciled", { updated, total: entries.length });
  }
  return out;
}
