import { cookies, headers } from "next/headers";
import { LANG_COOKIE } from "./i18n-core";
import { shouldUseSecureSessionCookie } from "./requestOrigin";
import { THEME_COOKIE, parseThemePreference, type ThemePreference } from "./theme-mode";

const PREFERENCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export async function setLangPreferenceCookie(lang: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(LANG_COOKIE, lang, {
    path: "/",
    maxAge: PREFERENCE_COOKIE_MAX_AGE,
  });
}

export async function setThemePreferenceCookie(value: string): Promise<ThemePreference> {
  const preference = parseThemePreference(value);
  const cookieStore = await cookies();
  if (preference === "system") {
    cookieStore.delete(THEME_COOKIE);
    return preference;
  }
  const secure = shouldUseSecureSessionCookie(await headers());
  cookieStore.set(THEME_COOKIE, preference, {
    path: "/",
    maxAge: PREFERENCE_COOKIE_MAX_AGE,
    sameSite: "lax",
    secure,
    httpOnly: false,
  });
  return preference;
}