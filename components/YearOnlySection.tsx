import type { CSSProperties } from "react";
import { formatTemplate, tFor } from "@/lib/i18n";
import type { Lang, UpcomingGame } from "@/lib/types";
import { UpcomingSectionContent } from "./UpcomingSection";

export function YearOnlySection({
  lang,
  year,
  games,
}: {
  lang: Lang;
  year: number;
  games: UpcomingGame[];
}) {
  const t = tFor(lang);
  if (!games.length) return null;

  const rows = Math.ceil(games.length / 5);
  const yearOnlyStyle = {
    "--calendar-year-block-min": `calc(${rows} * var(--compact-card-height) + var(--calendar-year-block-title-min))`,
  } as CSSProperties;

  return (
    <UpcomingSectionContent
      lang={lang}
      games={games}
      keyPrefix="year-only-"
      rows={rows}
      gridClassName="compact-grid year-grid fit capped h-full"
      wrapperClassName="calendar-year-only flex min-w-0 flex-col gap-1"
      wrapperStyle={yearOnlyStyle}
      maxHeightVar="--compact-card-height"
      title={
        <h2 className="text-scale-11 leading-tight font-semibold truncate">
          {formatTemplate(t("calendar.knownYear.title"), { year, count: games.length })}
        </h2>
      }
    />
  );
}