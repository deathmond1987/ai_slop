export const ONBOARDING_TARGETS = [
  "sign-in",
  "enter",
  "lang",
  "theme",
  "steam-save",
  "steam-remove",
  "store-save",
  "store-remove",
  "proxy-save",
  "proxy-remove",
] as const;

export type OnboardingTarget = (typeof ONBOARDING_TARGETS)[number];

export const ONBOARDING_TARGET_SET = new Set<string>(ONBOARDING_TARGETS);

export const SETTINGS_SAVED_TARGETS = new Set<string>([
  "sign-in",
  "enter",
  "lang",
  "theme",
  "calendar-bg",
  "calendar-bg-blur",
  "card-scale",
  "steam-save",
  "steam-save-failed",
  "steam-remove",
  "steam-remove-failed",
  "store-save",
  "store-save-failed",
  "store-remove",
  "store-remove-failed",
  "proxy-save",
  "proxy-save-failed",
  "proxy-remove",
  "proxy-remove-failed",
  "proxy-invalid",
  "settings-save-failed",
  "homepage-token-created",
  "homepage-token-failed",
  "homepage-token-revoked",
]);

export function parseSavedTarget(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && SETTINGS_SAVED_TARGETS.has(value) ? value : null;
}