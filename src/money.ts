/**
 * Money as signed BigInt minor units. There is no float anywhere in this
 * API: 0.1 + 0.2 has no representation here, so it cannot go wrong.
 */

export interface Currency {
  code: string;
  scale: number;
}

export const USD: Currency = { code: "USD", scale: 2 };
export const EUR: Currency = { code: "EUR", scale: 2 };
export const JPY: Currency = { code: "JPY", scale: 0 };
export const BHD: Currency = { code: "BHD", scale: 3 };

const AMOUNT = /^-?(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;

export class InvalidAmount extends Error {}

export function parseAmount(text: string, currency: Currency): bigint {
  const match = AMOUNT.exec(text);
  if (!match) {
    throw new InvalidAmount(`not a decimal amount: ${JSON.stringify(text)}`);
  }
  const whole = match[1];
  const fraction = match[2] ?? "";
  if (fraction.length > currency.scale) {
    throw new InvalidAmount(
      `${currency.code} allows ${currency.scale} decimal places, got ${fraction.length}`,
    );
  }
  const scaled =
    BigInt(whole) * 10n ** BigInt(currency.scale) +
    BigInt(fraction.padEnd(currency.scale, "0") || "0");
  return text.startsWith("-") ? -scaled : scaled;
}

export function formatAmount(minor: bigint, currency: Currency): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const base = 10n ** BigInt(currency.scale);
  const whole = absolute / base;
  const fraction = (absolute % base).toString().padStart(currency.scale, "0");
  const body =
    currency.scale === 0 ? whole.toString() : `${whole.toString()}.${fraction}`;
  return negative ? `-${body}` : body;
}

export function add(a: bigint, b: bigint): bigint {
  return a + b;
}

export function subtract(a: bigint, b: bigint): bigint {
  return a - b;
}

export function multiplyByInteger(minor: bigint, factor: bigint): bigint {
  return minor * factor;
}

/** Split an amount into `parts` shares whose sum is exactly the original. */
export function allocate(minor: bigint, parts: number): bigint[] {
  if (!Number.isInteger(parts) || parts < 1) {
    throw new InvalidAmount("parts must be a positive integer");
  }
  const count = BigInt(parts);
  const base = minor / count;
  const remainder = minor - base * count;
  const sign = remainder < 0n ? -1n : 1n;
  const extra = remainder < 0n ? -remainder : remainder;
  return Array.from({ length: parts }, (_, index) =>
    BigInt(index) < extra ? base + sign : base,
  );
}
