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

const MONTH_MIN_YEAR = 1970;
const MONTH_MAX_YEARS_AHEAD = 50;

export function parseMonth(raw: string | string[] | undefined): { year: number; month1: number } {
  const today = new Date();
  const def = { year: today.getUTCFullYear(), month1: today.getUTCMonth() + 1 };
  if (!raw) return def;
  const s = Array.isArray(raw) ? raw[0] : raw;
  const m = /^(\d{4})-(\d{2})$/.exec(s ?? "");
  if (!m) return def;
  const y = Number(m[1]);
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) return def;
  if (y < MONTH_MIN_YEAR || y > today.getUTCFullYear() + MONTH_MAX_YEARS_AHEAD) return def;
  return { year: y, month1: mm };
}
