import { localDateFromTs, type TzSpec } from "./release-time-core.ts";

export type CalendarView = "grid" | "list" | "history";
export type CalendarSide = "tbd" | "earlyAccess";

export const VIEW_COOKIE = "calendar_view";

export function parseView(raw: string | string[] | undefined): CalendarView | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "grid" || value === "list" || value === "history") return value;
  return null;
}

export function parseCalendarSide(raw: string | string[] | undefined): CalendarSide {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "early-access" || value === "earlyAccess" || value === "ea") return "earlyAccess";
  return "tbd";
}

export function calendarSideQueryValue(side: CalendarSide): "tbd" | "early-access" {
  return side === "earlyAccess" ? "early-access" : "tbd";
}

export function monthFromFormData(formData: FormData): string | undefined {
  const raw = formData.get("month");
  if (typeof raw !== "string" || !/^\d{4}-\d{2}$/.test(raw)) return undefined;
  const month = Number(raw.slice(5, 7));
  return month >= 1 && month <= 12 ? raw : undefined;
}

export function viewFromFormData(formData: FormData): CalendarView {
  const raw = formData.get("view");
  return parseView(typeof raw === "string" ? raw : undefined) ?? "grid";
}

export function sideFromFormData(formData: FormData): string | undefined {
  const raw = formData.get("side");
  if (typeof raw !== "string") return undefined;
  return calendarSideQueryValue(parseCalendarSide(raw));
}

const MONTH_MIN_YEAR = 1970;
const MONTH_MAX_YEARS_AHEAD = 50;

function defaultMonth(tz?: TzSpec | null): { year: number; month1: number } {
  if (tz) {
    const iso = localDateFromTs(Date.now() / 1000, tz);
    return { year: Number(iso.slice(0, 4)), month1: Number(iso.slice(5, 7)) };
  }
  const today = new Date();
  return { year: today.getUTCFullYear(), month1: today.getUTCMonth() + 1 };
}

export function parseMonth(
  raw: string | string[] | undefined,
  tz?: TzSpec | null
): { year: number; month1: number } {
  const def = defaultMonth(tz);
  if (!raw) return def;
  const s = Array.isArray(raw) ? raw[0] : raw;
  const m = /^(\d{4})-(\d{2})$/.exec(s ?? "");
  if (!m) return def;
  const y = Number(m[1]);
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) return def;
  if (y < MONTH_MIN_YEAR || y > def.year + MONTH_MAX_YEARS_AHEAD) return def;
  return { year: y, month1: mm };
}
