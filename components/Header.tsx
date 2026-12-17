import Link from "next/link";
import { getAppVersion } from "@/lib/app-version";
import { tFor } from "@/lib/i18n";
import type { ReleaseCountdownCandidate, TzSpec } from "@/lib/release-time-core";
import type { ThemePreference } from "@/lib/theme-mode";
import type { Lang } from "@/lib/types";
import type { WishlistTotalResponse } from "@/lib/wishlist-total";
import { HeaderUserMenu } from "./HeaderUserMenu";
import { NextReleaseCountdown } from "./NextReleaseCountdown";
import { WishlistPriceCounter } from "./WishlistPriceCounter";
import { ThemeToggleButton } from "./ThemeToggleButton";

export function Header({
  lang,
  theme,
  signedIn,
  displayName,
  avatar,
  storeCc,
  initialTotal,
  releaseCandidates,
  tz,
}: {
  lang: Lang;
  theme: ThemePreference;
  signedIn: boolean;
  displayName?: string;
  avatar?: string;
  storeCc?: string;
  initialTotal?: WishlistTotalResponse;
  releaseCandidates?: readonly ReleaseCountdownCandidate[];
  tz?: TzSpec | null;
}) {
  const t = tFor(lang);
  const appVersion = getAppVersion();
  const counterKey = [
    signedIn ? "in" : "out",
    storeCc ?? "",
    initialTotal?.ready ?? false,
    initialTotal?.totalCents ?? "",
    initialTotal?.currency ?? "",
    initialTotal?.discountTotalCents ?? "",
    initialTotal?.discounts?.length ?? 0,
    initialTotal?.items?.length ?? 0,
  ].join("|");
  return (
    <header className="app-shell relative flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-zinc-200 dark:border-zinc-800 px-3 py-2">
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
        <NextReleaseCountdown
          candidates={releaseCandidates ?? []}
          tz={tz}
          lang={lang}
          className="hidden font-mono tabular-nums opacity-80 md:absolute md:left-1/2 md:top-1/2 md:inline-flex md:-translate-x-1/2 md:-translate-y-1/2"
        />
        <WishlistPriceCounter
          key={counterKey}
          lang={lang}
          signedIn={signedIn}
          refreshKey={storeCc}
          initialTotal={initialTotal}
          labels={{
            label: t("header.wishlistTotal"),
            refreshing: t("wishlist.refreshing"),
            refreshFailed: t("wishlist.refreshFailed"),
            calculating: t("wishlist.calculating"),
            private: t("error.wishlistHidden"),
            unavailable: t("wishlist.unavailable"),
          }}
        />
        <ThemeToggleButton theme={theme} label={t("theme.toggle")} />
        {signedIn ? (
          <HeaderUserMenu
            avatar={avatar}
            displayName={displayName}
            steamUserLabel={t("common.steamUser")}
            logoutLabel={t("nav.logout")}
          />
        ) : (
          <a
            href="/auth/login"
            className="rounded bg-[#1b2838] px-3 py-1.5 text-xs text-white hover:bg-[#2a475e]"
          >
            {t("nav.login")}
          </a>
        )}
      </div>
    </header>
  );
}
