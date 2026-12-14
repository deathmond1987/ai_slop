import Link from "next/link";
import { tFor, formatMonthYear } from "@/lib/i18n";
import { shiftMonth } from "@/lib/calendar";
import { buildQuery } from "@/lib/pagination";
import { localDateFromTs, type TzSpec } from "@/lib/release-time-core";
import type { Lang } from "@/lib/types";

function monthHref(year: number, month1: number, query?: Record<string, unknown>) {
  const monthValue = `${year}-${String(month1).padStart(2, "0")}`;
  return `/calendar?${buildQuery({ ...query, month: monthValue, view: "grid" })}`;
}

export function MonthSideNav({
  lang,
  year,
  month1,
  direction,
  query,
}: {
  lang: Lang;
  year: number;
  month1: number;
  direction: "prev" | "next";
  query?: Record<string, unknown>;
}) {
  const target = shiftMonth(year, month1, direction === "prev" ? -1 : 1);
  return (
    <Link
      href={monthHref(target.year, target.month1, query)}
      aria-label={formatMonthYear(lang, target.month1, target.year)}
      title={formatMonthYear(lang, target.month1, target.year)}
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-300 bg-white hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:hover:bg-zinc-800"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {direction === "prev" ? (
          <>
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </>
        ) : (
          <>
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </>
        )}
      </svg>
    </Link>
  );
}

export function MonthTodayLink({
  lang,
  year,
  month1,
  query,
  tz,
}: {
  lang: Lang;
  year: number;
  month1: number;
  query?: Record<string, unknown>;
  tz?: TzSpec | null;
}) {
  const t = tFor(lang);
  const now = new Date();
  const localToday = tz ? localDateFromTs(now.getTime() / 1000, tz) : null;
  const todayYear = localToday ? Number(localToday.slice(0, 4)) : now.getUTCFullYear();
  const todayMonth1 = localToday ? Number(localToday.slice(5, 7)) : now.getUTCMonth() + 1;
  const current = `${year}-${String(month1).padStart(2, "0")}`;
  const todayStr = `${todayYear}-${String(todayMonth1).padStart(2, "0")}`;

  if (current === todayStr) return null;

  return (
    <Link href={monthHref(todayYear, todayMonth1, query)} className="text-scale-10 underline opacity-70 hover:opacity-100">
      {t("calendar.today")}
    </Link>
  );
}
