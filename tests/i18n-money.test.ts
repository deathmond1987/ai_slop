import test from "node:test";
import assert from "node:assert/strict";
import { formatMoney } from "../lib/money.ts";

test("formats money as comma-free integers with the currency symbol suffix", () => {
  assert.equal(formatMoney(3890000, "kzt"), "38900₸");
  assert.equal(formatMoney(3890000, "KZT"), "38900₸");
  assert.equal(formatMoney(123456789, "usd"), "1234567$");
  assert.equal(formatMoney(100000000, "JPY"), "1000000¥");
  assert.equal(formatMoney(-500, "eur"), "-5€");
  assert.equal(formatMoney(129900, "rub"), "1299₽");
  assert.equal(formatMoney(99, null), "0");
  assert.equal(formatMoney(1000, undefined), "10");
  assert.equal(formatMoney(129900, "xyz"), "1299 XYZ");
});