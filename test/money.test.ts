import assert from "node:assert/strict";
import test from "node:test";

import {
  BHD,
  InvalidAmount,
  JPY,
  USD,
  allocate,
  formatAmount,
  parseAmount,
} from "../src/money.ts";

/** mulberry32: deterministic, so a failing fuzz case reproduces exactly. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("parses and formats minor units exactly", () => {
  assert.equal(parseAmount("0.01", USD), 1n);
  assert.equal(parseAmount("-12.30", USD), -1230n);
  assert.equal(parseAmount("1230", JPY), 1230n);
  assert.equal(parseAmount("1.234", BHD), 1234n);
  assert.equal(formatAmount(-1230n, USD), "-12.30");
  assert.equal(formatAmount(0n, JPY), "0");
  assert.equal(formatAmount(7n, USD), "0.07");
});

test("keeps full precision beyond 2^53", () => {
  const text = "9007199254740993.99";
  const minor = parseAmount(text, USD);
  assert.equal(minor, 900719925474099399n);
  assert.equal(formatAmount(minor, USD), text);
  assert.notEqual(Number(text), Number(text) + 1);
});

test("rejects everything that is not a plain decimal", () => {
  for (const text of [
    "",
    "1.",
    ".5",
    "+1",
    " 1",
    "1 ",
    "1,000",
    "1e3",
    "01",
    "--1",
    "1.-2",
    "NaN",
  ]) {
    assert.throws(() => parseAmount(text, USD), InvalidAmount, text);
  }
  assert.throws(() => parseAmount("1.2345", BHD), InvalidAmount);
  assert.throws(() => parseAmount("1.5", JPY), InvalidAmount);
});

test("round-trips canonical amounts for every scale", () => {
  const random = rng(42);
  const currencies = [USD, JPY, BHD];
  for (const currency of currencies) {
    for (let i = 0; i < 500; i++) {
      const whole = BigInt(Math.floor(random() * 1e12));
      const digits =
        currency.scale === 0
          ? ""
          : "." +
            Math.floor(random() * 10 ** currency.scale)
              .toString()
              .padStart(currency.scale, "0");
      const text = `${whole}${digits}`;
      assert.equal(formatAmount(parseAmount(text, currency), currency), text);
    }
  }
});

test("allocate never loses a minor unit", () => {
  assert.deepEqual(allocate(10n, 3), [4n, 3n, 3n]);
  assert.deepEqual(allocate(-10n, 3), [-4n, -3n, -3n]);
  assert.deepEqual(allocate(0n, 4), [0n, 0n, 0n, 0n]);
  const random = rng(7);
  for (let i = 0; i < 200; i++) {
    const amount = BigInt(Math.floor(random() * 1e9)) - 500000000n;
    const parts = 1 + Math.floor(random() * 12);
    const shares = allocate(amount, parts);
    assert.equal(
      shares.reduce((sum, share) => sum + share, 0n),
      amount,
    );
  }
});
