import { tFor } from "@/lib/i18n-core";
import type { Lang, UpcomingGame } from "@/lib/types";
import { UpcomingSectionContent } from "./UpcomingSection";

export function TBDSection({ lang, games }: { lang: Lang; games: UpcomingGame[] }) {
  const t = tFor(lang);
  if (!games.length) {
    return (
      <div className="rounded border border-dashed border-zinc-300 dark:border-zinc-700 p-1.5 text-scale-10 opacity-60">
        {t("calendar.tbd.empty")}
      </div>
    );
  }

  const singleColumn = games.length <= 8;
  const rows = singleColumn ? games.length : Math.ceil(games.length / 2);

  return (
    <UpcomingSectionContent
      lang={lang}
      games={games}
      keyPrefix="tbd-"
      rows={rows}
      gridClassName={`compact-grid tbd-grid fit h-full${singleColumn ? " single-column" : ""}`}
      wrapperClassName="calendar-side-section flex min-w-0 flex-col gap-1"
    />
  );
}