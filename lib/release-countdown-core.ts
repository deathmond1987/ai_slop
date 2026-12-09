import type { Lang } from "./types";

const MS_PER_DAY = 86_400_000;

function parseIsoUtc(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ts = Date.UTC(year, month - 1, day);
  const check = new Date(ts);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return ts;
}

export function localTodayISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function releaseCountdownDays(releaseIso: string, todayIso: string): number | null {
  const release = parseIsoUtc(releaseIso);
  const today = parseIsoUtc(todayIso);
  if (release === null || today === null) return null;
  return Math.round((release - today) / MS_PER_DAY);
}

function dayUnitWord(n: number, lang: Lang): string {
  if (lang !== "ru") return n === 1 ? "day" : "days";
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дня";
  return "дней";
}

export function releaseCountdownText(
  releaseIso: string,
  todayIso: string,
  lang: Lang,
  t: (key: string) => string
): string | null {
  const days = releaseCountdownDays(releaseIso, todayIso);
  if (days === null || days < 0) return null;
  if (days === 0) return t("calendar.releasesToday");
  return t("calendar.daysUntilRelease")
    .replace("{days}", String(days))
    .replace("{unit}", dayUnitWord(days, lang));
}