// Pre-pilot audit (5 Dec 2026): money is typed in the workspace currency and kept in whole cents.
import test from "node:test";
import assert from "node:assert/strict";
import { centsToPrice, priceToCents } from "../lib/money-text";

test("typed amounts become whole cents: the $90 floor is 90.00, not 9000", () => {
  assert.equal(priceToCents("90.00"), "9000");
  assert.equal(priceToCents("90"), "9000");
  assert.equal(priceToCents("90.5"), "9050");
  assert.equal(priceToCents(" 90,50 "), "9050", "a decimal comma, as French users type it");
  assert.equal(priceToCents("0"), "0");
  assert.equal(priceToCents("0.01"), "1");
  assert.equal(priceToCents("999999999999.99"), "99999999999999");
  for (const bad of ["", " ", "-1", "1.234", "01", "1,000.00", "1.000,00", "$90", "9e3", "90.", ".5", "1 000"])
    assert.equal(priceToCents(bad), null, JSON.stringify(bad));
});

test("cents shown back in a form round-trip", () => {
  assert.equal(centsToPrice("9000"), "90.00");
  assert.equal(centsToPrice("5"), "0.05");
  assert.equal(centsToPrice(BigInt(-150)), "-1.50");
  for (const c of ["0", "1", "99", "100", "123456"]) assert.equal(priceToCents(centsToPrice(c)), c);
});
