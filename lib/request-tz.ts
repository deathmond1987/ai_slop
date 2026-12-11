import "server-only";
import { cookies } from "next/headers";
import { UI_TZ_COOKIE, resolveTzSpec, type TzSpec } from "./release-time-core";

/**
 * Resolves the request time zone: the saved fixed offset wins, then the
 * browser IANA zone cookie, then null (store PT fallback).
 */
export async function resolveRequestTz(tzOffsetMinutes?: number | null): Promise<TzSpec> {
  const cookieStore = await cookies();
  const zone = cookieStore.get(UI_TZ_COOKIE)?.value ?? null;
  return resolveTzSpec({ tzOffsetMinutes, cookieZone: zone });
}