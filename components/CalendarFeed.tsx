import "server-only";
import {
  buildByDateMap,
  buildByYearMap,
  buildCombinedReleaseGroups,
  buildDateGroups,
  buildMonthGrid,
  buildYearGroups,
  todayISO,
} from "@/lib/calendar";
import { logDebug } from "@/lib/debug";
import { calendarSideQueryValue, type CalendarSide } from "@/lib/display-mode";
import { formatMonthYear, formatTemplate, tFor, weekdayNames } from "@/lib/i18n";
import { loadCalendarFeedData } from "@/lib/calendar-feed-data";
import type { CalendarView } from "@/lib/display-mode";
import { shiftReleaseDatesToLocal, type TzSpec } from "@/lib/release-time-core";
import type { IdentifiedSession, Lang, UpcomingGame } from "@/lib/types";
import { CalendarGrid } from "./CalendarGrid";
import { CalendarSidePanel } from "./CalendarSidePanel";
import { ReleaseDateList, type ReleaseMonthGroup } from "./ReleaseDateList";
import { YearOnlySection } from "./YearOnlySection";
import { MonthSideNav, MonthTodayLink } from "./MonthNav";
import { ScrollableReleaseList } from "./ScrollableReleaseList";

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickRandomMonthBackgroundImage(
  games: UpcomingGame[],
  monthValue: string,
  today: string,
  steamId: string
): string | undefined {
  const withImages = games.filter((game) => game.releaseDate && game.headerImage);
  const monthCandidates = withImages.filter((game) =>
    game.releaseDate?.startsWith(monthValue)
  );
  if (monthCandidates.length) {
    let best: UpcomingGame | undefined;
    let bestHash = -1;
    for (const game of monthCandidates) {
      const h = hashString(`${steamId}:${monthValue}:${game.appid}`);
      if (h > bestHash) {
        bestHash = h;
        best = game;
      }
    }
    return best?.headerImage;
  }
  const upcoming = withImages
    .filter((game) => (game.releaseDate ?? "") >= today)
    .sort((a, b) => (a.releaseDate ?? "").localeCompare(b.releaseDate ?? ""));
  return upcoming[0]?.headerImage;
}

export async function CalendarFeed({
  session,
  lang,
  view,
  side,
  year,
  month1,
  bgExperimental,
  tz,
}: {
  session: IdentifiedSession;
  lang: Lang;
  view: CalendarView;
  side: CalendarSide;
  year: number;
  month1: number;
  bgExperimental?: boolean;
  tz?: TzSpec | null;
}) {
  const { manualEntries, result } = await loadCalendarFeedData(session, tz ?? null);
  const games = shiftReleaseDatesToLocal(result.games, tz ?? null);
  logDebug("calendar.manualDates.merged", { entries: manualEntries.length });
  logDebug("calendarFeed.render", {
    view,
    side,
    year,
    month1,
    gameCount: games.length,
    warningCount: result.warnings.length,
    wishlistPrivate: result.wishlistPrivate,
  });
  const t = tFor(lang);

  const today = todayISO(tz);
  const tbd: UpcomingGame[] = [];
  for (const g of games) {
    if (!g.releaseDate && typeof g.releaseYear !== "number") tbd.push(g);
  }

  const yearGroups = buildYearGroups(buildByYearMap(games));
  const yearOnlyForSelectedYear =
    view === "grid" ? yearGroups.find((group) => group.year === year)?.games ?? [] : [];
  const byDate = buildByDateMap(games);
  const dateGroups = buildDateGroups(byDate);
  const allListSections: ReleaseMonthGroup[] =
    view === "list"
      ? buildCombinedReleaseGroups(dateGroups, yearGroups).map((group) =>
          group.kind === "month"
            ? {
                key: group.key,
                label: formatMonthYear(lang, group.month1, group.year),
                dates: group.dates,
              }
            : {
                key: group.key,
                label: formatTemplate(t("calendar.knownYear.title"), {
                  year: group.year,
                  count: group.games.length,
                }),
                dates: [],
                yearOnlyGames: group.games,
              }
        )
      : [];
  const monthValue = `${year}-${String(month1).padStart(2, "0")}`;
  const bgImage = bgExperimental
    ? pickRandomMonthBackgroundImage(games, monthValue, today, session.steamId)
    : undefined;
  const query: Record<string, string | number> = {
    month: monthValue,
    view,
    side: calendarSideQueryValue(side),
  };

  const grid = buildMonthGrid(year, month1, today);

  return (
    <>
      {bgImage ? (
        <div className="calendar-bg-layer" aria-hidden="true">
          <div
            className="calendar-bg-image"
            style={{ backgroundImage: `url(${JSON.stringify(bgImage)})` }}
          />
          <div className="calendar-bg-wash" />
        </div>
      ) : null}
      {(result.warnings.length > 0 || result.wishlistPrivate) && (
        <div className="relative z-10 text-scale-11 leading-tight bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-300 dark:border-yellow-700 rounded p-2 flex flex-col gap-0.5">
          {result.warnings.map((w) => {
            const text =
              w === "wishlistPartial"
                ? formatTemplate(t(`error.${w}`), {
                    shown: result.wishlistShown,
                    total: result.wishlistTotalKnown ?? result.wishlistShown,
                  })
                : t(`error.${w}`);
            return <div key={w}>{text}</div>;
          })}
        </div>
      )}

      <div className="calendar-feed-with-tbd min-w-0">
        <div
          className={`min-w-0 flex flex-col gap-[var(--calendar-feed-gap)]${
            view === "list" ? " calendar-feed-col-list" : ""
          }`}
        >
          {view === "grid" ? (
            <div key={monthValue} className="calendar-month-swap">
              <CalendarGrid
                lang={lang}
                grid={grid}
                byDate={byDate}
                tz={tz ?? null}
                monthLabel={formatMonthYear(lang, month1, year)}
                weekdays={weekdayNames(lang)}
                nav={{
                  prev: <MonthSideNav lang={lang} year={year} month1={month1} direction="prev" query={query} />,
                  next: <MonthSideNav lang={lang} year={year} month1={month1} direction="next" query={query} />,
                  today: <MonthTodayLink lang={lang} year={year} month1={month1} query={query} tz={tz} />,
                }}
              />
            </div>
          ) : (
            <ScrollableReleaseList>
              <ReleaseDateList lang={lang} groups={allListSections} tz={tz ?? null} />
            </ScrollableReleaseList>
          )}

          {view === "grid" && (
            <YearOnlySection lang={lang} year={year} games={yearOnlyForSelectedYear} />
          )}
        </div>

        <aside className="min-w-0">
          <CalendarSidePanel
            lang={lang}
            view={view}
            side={side}
            year={year}
            month1={month1}
            tbdGames={tbd}
          />
        </aside>
      </div>
    </>
  );
}
