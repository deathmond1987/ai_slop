import { formatReleaseTimeAt, type TzSpec } from "@/lib/release-time-core";
import type { Lang } from "@/lib/types";

/** Static localized release time; identical on server and client, no ticking. */
export function ReleaseTimeBadge({
  releaseTs,
  tz,
  lang,
  className,
}: {
  releaseTs?: number;
  tz?: TzSpec | null;
  lang: Lang;
  className?: string;
}) {
  if (typeof releaseTs !== "number") return null;
  return <span className={className}>{formatReleaseTimeAt(releaseTs, tz ?? null, lang)}</span>;
}