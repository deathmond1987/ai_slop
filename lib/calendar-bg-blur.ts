export const CALENDAR_BG_BLUR_MIN_PCT = -100;
export const CALENDAR_BG_BLUR_MAX_PCT = 100;
export const CALENDAR_BG_BLUR_STEP_PCT = 10;
export const CALENDAR_BG_BLUR_DEFAULT_PCT = 0;

export const CALENDAR_BG_BLUR_OPTIONS_PCT: number[] = Array.from(
  { length: (CALENDAR_BG_BLUR_MAX_PCT - CALENDAR_BG_BLUR_MIN_PCT) / CALENDAR_BG_BLUR_STEP_PCT + 1 },
  (_, index) => CALENDAR_BG_BLUR_MIN_PCT + index * CALENDAR_BG_BLUR_STEP_PCT
);

export function normalizeCalendarBgBlurPct(raw: unknown): number | undefined {
  const pct =
    typeof raw === "number"
      ? raw
      : Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isInteger(pct)) return undefined;
  if (pct < CALENDAR_BG_BLUR_MIN_PCT || pct > CALENDAR_BG_BLUR_MAX_PCT) return undefined;
  if (pct % CALENDAR_BG_BLUR_STEP_PCT !== 0) return undefined;
  return pct;
}

export function resolveCalendarBgBlurPct(raw: unknown): number {
  return normalizeCalendarBgBlurPct(raw) ?? CALENDAR_BG_BLUR_DEFAULT_PCT;
}

export function formatCalendarBgBlurPct(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

export function calendarBgBlurScaleFactor(pct: number): string {
  return String((100 + pct) / 100);
}