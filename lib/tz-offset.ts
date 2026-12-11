import {
  UTC_OFFSET_MAX_MINUTES,
  UTC_OFFSET_MIN_MINUTES,
  normalizeTzOffsetMinutes,
} from "./release-time-core";

export const TZ_AUTO_VALUE = "auto";
export const TZ_OFFSET_STEP_MINUTES = 60;

export const TZ_OFFSET_OPTIONS_MINUTES: number[] = Array.from(
  {
    length:
      (UTC_OFFSET_MAX_MINUTES - UTC_OFFSET_MIN_MINUTES) / TZ_OFFSET_STEP_MINUTES + 1,
  },
  (_, index) => UTC_OFFSET_MIN_MINUTES + index * TZ_OFFSET_STEP_MINUTES
);

/** Form value: "" or "auto" clears the override (null); invalid input is undefined. */
export function normalizeTzOffsetFormValue(
  raw: FormDataEntryValue | string | null | undefined
): number | null | undefined {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed || trimmed === TZ_AUTO_VALUE) return null;
  return normalizeTzOffsetMinutes(trimmed) ?? undefined;
}

export function formatTzOffsetLabel(minutes: number): string {
  if (minutes === 0) return "UTC+0";
  const sign = minutes > 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return rest === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(rest).padStart(2, "0")}`;
}