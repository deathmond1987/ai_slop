import Link from "next/link";
import { getAppVersion } from "@/lib/app-version";
import { tFor } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import type { ThemePreference } from "@/lib/theme-mode";
import { ThemeToggleButton } from "@/components/ThemeToggleButton";

export function HeaderSkeleton({
  lang,
  theme,
}: {
  lang: Lang;
  theme: ThemePreference;
}) {
  const t = tFor(lang);
  const appVersion = getAppVersion();

  return (
    <header className="app-shell flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-zinc-200 dark:border-zinc-800 px-3 py-2">
      <Link href="/" className="flex items-baseline gap-2 font-semibold tracking-tight text-base">
        <span>{t("app.title")}</span>
        <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
          {appVersion}
        </span>
      </Link>
      <nav className="flex items-center gap-2 text-xs ml-2">
        <Link href="/calendar" className="hover:underline">
          {t("nav.calendar")}
        </Link>
        <Link href="/settings" className="hover:underline">
          {t("nav.settings")}
        </Link>
      </nav>
      <div className="ml-auto flex items-center gap-2 text-xs">
        <span className="inline-block h-4 w-28 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
        <ThemeToggleButton theme={theme} label={t("theme.toggle")} />
        <span className="inline-block h-6 w-24 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
      </div>
    </header>
  );
}