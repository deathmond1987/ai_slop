export const CALENDAR_CARD_SCALE_MIN_PCT = -40;
export const CALENDAR_CARD_SCALE_MAX_PCT = 100;
export const CALENDAR_CARD_SCALE_STEP_PCT = 10;
export const CALENDAR_CARD_SCALE_DEFAULT_PCT = 0;
export const CALENDAR_CARD_SCALE_BASELINE_PCT = 20;

export const CALENDAR_CARD_SCALE_OPTIONS_PCT: number[] = Array.from(
  { length: (CALENDAR_CARD_SCALE_MAX_PCT - CALENDAR_CARD_SCALE_MIN_PCT) / CALENDAR_CARD_SCALE_STEP_PCT + 1 },
  (_, index) => CALENDAR_CARD_SCALE_MIN_PCT + index * CALENDAR_CARD_SCALE_STEP_PCT
);

export function normalizeCalendarCardScalePct(raw: unknown): number | undefined {
  const pct =
    typeof raw === "number"
      ? raw
      : Number.parseInt(String(raw ?? "").trim(), 10);
  if (!Number.isInteger(pct)) return undefined;
  if (pct < CALENDAR_CARD_SCALE_MIN_PCT || pct > CALENDAR_CARD_SCALE_MAX_PCT) return undefined;
  if (pct % CALENDAR_CARD_SCALE_STEP_PCT !== 0) return undefined;
  return pct;
}

export function resolveCalendarCardScalePct(raw: unknown): number {
  return normalizeCalendarCardScalePct(raw) ?? CALENDAR_CARD_SCALE_DEFAULT_PCT;
}

export function formatCalendarCardScalePct(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

export function calendarCardScaleFactor(pct: number): string {
  return String((100 + CALENDAR_CARD_SCALE_BASELINE_PCT + pct) / 100);
}