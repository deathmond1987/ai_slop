import { tFor } from "@/lib/i18n-core";
import type { Lang, UpcomingGame } from "@/lib/types";
import { UpcomingSectionContent } from "./UpcomingSection";

export function EarlyAccessSection({
  lang,
  games,
  loading = false,
  onBlacklist,
  onSetReleaseDate,
}: {
  lang: Lang;
  games: UpcomingGame[];
  loading?: boolean;
  onBlacklist?: (game: UpcomingGame) => Promise<boolean>;
  onSetReleaseDate?: (game: UpcomingGame, date: string, time?: string | null) => Promise<boolean>;
}) {
  const t = tFor(lang);

  if (!games.length) {
    if (loading) {
      return (
        <div className="calendar-side-section flex min-w-0 flex-col gap-1" aria-busy="true" />
      );
    }

    return (
      <div className="calendar-side-section flex min-w-0 flex-col gap-1">
        <div className="rounded border border-dashed border-zinc-300 dark:border-zinc-700 p-1.5 text-scale-10 opacity-60">
          {t("calendar.earlyAccess.empty")}
        </div>
      </div>
    );
  }

  const singleColumn = games.length <= 8;
  const rows = singleColumn ? games.length : Math.ceil(games.length / 2);

  return (
    <UpcomingSectionContent
      lang={lang}
      games={games}
      keyPrefix="early-access-"
      rows={rows}
      gridClassName={`compact-grid tbd-grid fit h-full${singleColumn ? " single-column" : ""}`}
      wrapperClassName="calendar-side-section flex min-w-0 flex-col gap-1"
      wrapperAriaBusy={loading}
      onBlacklist={onBlacklist}
      onSetReleaseDate={onSetReleaseDate}
    />
  );
}