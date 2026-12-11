import type { CSSProperties, ReactNode } from "react";
import type { Lang, UpcomingGame } from "@/lib/types";
import { FitBlock } from "./FitBlock";
import { GameCard } from "./GameCard";

export function UpcomingSectionContent({
  lang,
  games,
  keyPrefix,
  rows,
  gridClassName,
  wrapperClassName,
  wrapperStyle,
  wrapperAriaBusy,
  title = null,
  maxHeightVar,
  onBlacklist,
  onSetReleaseDate,
}: {
  lang: Lang;
  games: UpcomingGame[];
  keyPrefix: string;
  rows: number;
  gridClassName: string;
  wrapperClassName: string;
  wrapperStyle?: CSSProperties;
  wrapperAriaBusy?: boolean;
  title?: ReactNode;
  maxHeightVar?: string;
  onBlacklist?: (game: UpcomingGame) => Promise<boolean>;
  onSetReleaseDate?: (game: UpcomingGame, date: string, time?: string | null) => Promise<boolean>;
}) {
  return (
    <div
      className={wrapperClassName}
      style={wrapperStyle}
      aria-busy={wrapperAriaBusy || undefined}
    >
      {title}
      <FitBlock rows={rows} maxHeightVar={maxHeightVar} className="min-w-0">
        <div className={gridClassName}>
          {games.map((g) => (
            <GameCard
              key={`${keyPrefix}${g.appid}`}
              game={g}
              lang={lang}
              variant="compact"
              onBlacklist={onBlacklist}
              onSetReleaseDate={onSetReleaseDate}
            />
          ))}
        </div>
      </FitBlock>
    </div>
  );
}