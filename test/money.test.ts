import assert from "node:assert/strict";
import test from "node:test";

import {
  BHD,
  type Currency,
  EUR,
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

test("rejects whitespace, bare signs, and malformed decimals", () => {
  for (const text of [
    " ",
    "\t",
    "\n",
    "+",
    "-",
    "0.",
    "-.5",
    "1..2",
    "1_0",
    "00",
    "-00",
    "1\u00a02", // a non-breaking space is not whitespace the grammar accepts
  ]) {
    assert.throws(
      () => parseAmount(text, USD),
      InvalidAmount,
      JSON.stringify(text),
    );
  }
});

test("rejects unicode digits instead of leaking a BigInt error", () => {
  // These read as numbers to a human and BigInt would reject them with a
  // TypeError; the strict ASCII grammar must reject them as InvalidAmount.
  for (const text of ["１２３", "١٢٣", "1٠2"]) {
    assert.throws(() => parseAmount(text, USD), InvalidAmount, text);
  }
});

test("negative zero is zero, and formatting never emits a minus sign", () => {
  assert.equal(parseAmount("-0", USD), 0n);
  assert.equal(parseAmount("-0.00", USD), 0n);
  assert.equal(parseAmount("-0", JPY), 0n);
  assert.equal(formatAmount(0n, USD), "0.00");
  assert.equal(formatAmount(-0n, USD), "0.00");
  assert.ok(!formatAmount(0n, USD).startsWith("-"));
});

test("enforces the currency scale exactly at its boundary", () => {
  assert.equal(parseAmount("1.234", BHD), 1234n);
  assert.throws(() => parseAmount("1.2345", BHD), InvalidAmount);
  assert.equal(parseAmount("1", JPY), 1n);
  assert.throws(() => parseAmount("1.0", JPY), InvalidAmount);
  assert.equal(parseAmount("1.00", USD), 100n);
  assert.equal(parseAmount("1.00", EUR), 100n);
  assert.throws(() => parseAmount("1.000", USD), InvalidAmount);
});

test("round-trips negative amounts and zero through format/parse", () => {
  const cases: Array<[string, Currency]> = [
    ["-0.01", USD],
    ["-0.10", USD],
    ["-12.30", USD],
    ["-1230", JPY],
    ["-1.234", BHD],
    ["-1.00", EUR],
    ["0.00", USD],
    ["0", JPY],
    ["0.000", BHD],
  ];
  for (const [text, currency] of cases) {
    assert.equal(formatAmount(parseAmount(text, currency), currency), text);
  }
});

test("allocate leaves the remainder on the earliest shares", () => {
  assert.deepEqual(allocate(1n, 3), [1n, 0n, 0n]);
  assert.deepEqual(allocate(-1n, 3), [-1n, 0n, 0n]);
  assert.deepEqual(allocate(-10n, 4), [-3n, -3n, -2n, -2n]);
  assert.deepEqual(allocate(2n, 5), [1n, 1n, 0n, 0n, 0n]);
  assert.deepEqual(allocate(-2n, 5), [-1n, -1n, 0n, 0n, 0n]);
  assert.deepEqual(allocate(7n, 1), [7n]);
});

test("allocate rejects part counts that are not positive integers", () => {
  for (const parts of [0, -1, 1.5, NaN, Infinity, -Infinity]) {
    assert.throws(() => allocate(10n, parts), InvalidAmount, String(parts));
  }
});
