// Amounts are always integers in the currency's minor unit: dong for VND (no decimals),
// satang for THB, fen for CNY, cents for USD. No floats are stored anywhere.

export const DEFAULT_CURRENCY = 'VND';

const supportedCurrencies = new Set(Intl.supportedValuesOf('currency'));

/** True for an ISO 4217 code such as "VND", "THB" or "CNY". */
export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && supportedCurrencies.has(value);
}

/** Decimal places of a currency's minor unit: 0 for VND and JPY, 2 for THB and CNY. */
export function currencyDecimals(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits!;
}

export function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isPositiveAmount(value: unknown): value is number {
  return isAmount(value) && value > 0;
}

/**
 * Split `total` into integer shares proportional to `weights`, summing exactly to `total`.
 * Leftover minor units from rounding go to the earliest entries, one each.
 */
export function splitByWeights(total: number, weights: number[]): number[] {
  if (!isAmount(total)) throw new RangeError(`Invalid amount: ${total}`);
  if (weights.length === 0) throw new RangeError('Cannot split between zero participants');
  if (!weights.every((w) => Number.isSafeInteger(w) && w > 0)) {
    throw new RangeError('Weights must be positive integers');
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => Math.floor((total * w) / weightSum));
  let remainder = total - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % shares.length, remainder--) shares[i]++;
  return shares;
}

export function splitEqually(total: number, count: number): number[] {
  return splitByWeights(
    total,
    Array.from({ length: count }, () => 1),
  );
}

/**
 * Convert minor units of one currency into minor units of another, rounded to a whole unit.
 * `rate` is how much one major unit of `from` is worth in major units of `to`: 3891.05 for
 * CNY → VND, so 10,00 ¥ (1000) becomes 38.911 ₫. Used by the form's preview and the server alike.
 */
export function convertAmount(amount: number, from: string, to: string, rate: number): number {
  return Math.round(amount * rate * 10 ** (currencyDecimals(to) - currencyDecimals(from)));
}

/** The same number typed in another currency: "10" stays "10" when dong become yuan. */
export function rescaleAmount(amount: number, from: string, to: string): number {
  return convertAmount(amount, from, to, 1);
}

/**
 * Divide `total` in proportion to `weights` (zero allowed), summing exactly to `total`. Leftover
 * minor units go one each to the earliest entries with a weight. BigInt, because a large dong
 * total times a weight in fen does not fit in a safe integer.
 */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (sum <= 0n) throw new RangeError('Weights must add up to more than 0');
  const parts = weights.map((w) => Number((BigInt(total) * BigInt(w)) / sum));
  let remainder = total - parts.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % parts.length) {
    if (weights[i] === 0) continue;
    parts[i]++;
    remainder--;
  }
  return parts;
}
