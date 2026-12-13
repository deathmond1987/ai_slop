"use client";

import { useEffect } from "react";
import type { ThemePreference } from "@/lib/theme-mode";
import { applySystemThemeClasses, watchSystemTheme } from "@/lib/system-theme";

export function SystemThemeSync({ theme }: { theme: ThemePreference }) {
  useEffect(() => {
    if (theme !== "system") return;
    if (typeof window === "undefined" || !window.matchMedia) return;

    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;
    applySystemThemeClasses(root, theme, query.matches);

    return watchSystemTheme(query, (prefersDark) => {
      applySystemThemeClasses(root, theme, prefersDark);
    });
  }, [theme]);

  return null;
}