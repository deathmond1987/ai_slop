import { localTimeFromTs, type TzSpec } from "@/lib/release-time-core";

/** Static HH:MM release time; identical on server and client, no ticking. */
export function ReleaseTimeBadge({
  releaseTs,
  tz,
  className,
}: {
  releaseTs?: number;
  tz?: TzSpec | null;
  className?: string;
}) {
  if (typeof releaseTs !== "number") return null;
  return <span className={className}>{localTimeFromTs(releaseTs, tz ?? null)}</span>;
}