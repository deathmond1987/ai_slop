import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { UpcomingGame } from "@/lib/types";

/**
 * POSTs a manual release date (and an optional wall-clock time) for a game
 * and refreshes the server-rendered calendar. `time` semantics: a string
 * sets it, null clears it, undefined keeps whatever is stored.
 */
export function useSetReleaseDate() {
  const router = useRouter();
  return useCallback(
    async (game: UpcomingGame, date: string, time?: string | null): Promise<boolean> => {
      const body: Record<string, unknown> = {
        appid: game.appid,
        releaseDate: date,
        name: game.name,
        headerImage: game.headerImage,
      };
      if (time !== undefined) body.releaseTime = time;
      try {
        const response = await fetch("/api/release-date", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (response.ok) router.refresh();
        return response.ok;
      } catch {
        return false;
      }
    },
    [router]
  );
}