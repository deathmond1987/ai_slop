import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  localTodayISO,
  releaseCountdownDays,
  releaseCountdownText,
} from "../lib/release-countdown-core.ts";

const ru = JSON.parse(
  readFileSync(new URL("../i18n/ru.json", import.meta.url), "utf8")
) as Record<string, string>;
const en = JSON.parse(
  readFileSync(new URL("../i18n/en.json", import.meta.url), "utf8")
) as Record<string, string>;
const tRu = (key: string) => ru[key];
const tEn = (key: string) => en[key];

test("counts whole days between two ISO dates", () => {
  assert.equal(releaseCountdownDays("2026-12-14", "2026-12-09"), 5);
  assert.equal(releaseCountdownDays("2026-12-09", "2026-12-09"), 0);
  assert.equal(releaseCountdownDays("2026-12-08", "2026-12-09"), -1);
  assert.equal(releaseCountdownDays("2027-04-08", "2026-12-09"), 120);
  assert.equal(releaseCountdownDays("2026-13-01", "2026-12-09"), null);
  assert.equal(releaseCountdownDays("09.12.2026", "2026-12-09"), null);
  assert.equal(releaseCountdownDays("", "2026-12-09"), null);
});

test("formats the Russian countdown with correct plurals", () => {
  assert.equal(releaseCountdownText("2026-12-14", "2026-12-09", "ru", tRu), "5 дней до выхода");
  assert.equal(releaseCountdownText("2027-04-08", "2026-12-09", "ru", tRu), "120 дней до выхода");
  assert.equal(releaseCountdownText("2026-12-10", "2026-12-09", "ru", tRu), "1 день до выхода");
  assert.equal(releaseCountdownText("2026-12-11", "2026-12-09", "ru", tRu), "2 дня до выхода");
  assert.equal(releaseCountdownText("2026-12-13", "2026-12-09", "ru", tRu), "4 дня до выхода");
  assert.equal(releaseCountdownText("2026-12-20", "2026-12-09", "ru", tRu), "11 дней до выхода");
  assert.equal(releaseCountdownText("2026-12-30", "2026-12-09", "ru", tRu), "21 день до выхода");
  assert.equal(releaseCountdownText("2027-04-07", "2026-12-09", "ru", tRu), "119 дней до выхода");
  assert.equal(releaseCountdownText("2026-12-21", "2026-12-09", "ru", tRu), "12 дней до выхода");
});

test("formats the English countdown", () => {
  assert.equal(releaseCountdownText("2026-12-10", "2026-12-09", "en", tEn), "1 day until release");
  assert.equal(releaseCountdownText("2026-12-14", "2026-12-09", "en", tEn), "5 days until release");
  assert.equal(releaseCountdownText("2026-12-21", "2026-12-09", "en", tEn), "12 days until release");
});

test("marks today's release and hides past dates", () => {
  assert.equal(releaseCountdownText("2026-12-09", "2026-12-09", "ru", tRu), "Релиз сегодня");
  assert.equal(releaseCountdownText("2026-12-09", "2026-12-09", "en", tEn), "Releases today");
  assert.equal(releaseCountdownText("2026-12-08", "2026-12-09", "ru", tRu), null);
  assert.equal(releaseCountdownText("2026-12-08", "2026-12-09", "en", tEn), null);
});

test("builds today's ISO date in local time", () => {
  assert.equal(localTodayISO(new Date(2026, 11, 9, 23, 45)), "2026-12-09");
  assert.equal(localTodayISO(new Date(2027, 0, 1, 0, 0)), "2027-01-01");
});