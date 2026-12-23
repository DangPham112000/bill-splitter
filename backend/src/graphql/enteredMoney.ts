import {
  allocate,
  convertAmount,
  currencyDecimals,
  isCurrencyCode,
  isPositiveAmount,
} from '@bill-splitter/shared';
import { getExchangeRate } from '../exchangeRates.js';
import { settlementCurrencyOf, type SplitterModel } from '../models/index.js';
import { badInput } from './splitters.js';

/**
 * Money as a form sends it (DAN-112): an amount in the splitter's settlement currency, or an
 * `original` amount in another currency with, once known, the exact amount it came to.
 */
export interface MoneyInput {
  /**
   * In the settlement currency. With `original`: the exact amount charged, or null to estimate it
   * from today's rate. Left out on an update, it stays as it is unless `original` changed.
   */
  amount?: number | null;
  /** What was paid in another currency. Null: it was paid in the settlement currency after all. */
  original?: { currency: string; amount: number } | null;
}

export interface Original {
  currency: string;
  amount: number;
  /** Only while `amount` is an estimate: the rate it was made with, and that rate's date. */
  rate?: number | null;
  rateDate?: Date | null;
}

export interface Money {
  amount: number;
  original?: Original;
}

type SplitterDoc = InstanceType<typeof SplitterModel>;

/** True while the amount was converted with a daily rate and nobody has entered the exact one. */
export const isEstimated = (money: { original?: Original | null }) => Boolean(money.original?.rate);

const sameOriginal = (a: Original | null | undefined, b: Original | null | undefined) =>
  a?.currency === b?.currency && a?.amount === b?.amount;

/** The amount as it was entered, and its currency: what an exact split has to add up to. */
export const enteredAmount = (money: Money, splitter: SplitterDoc) => ({
  currency: money.original?.currency ?? settlementCurrencyOf(splitter),
  amount: money.original?.amount ?? money.amount,
});

/** Work out what to store from the input, given what an existing expense already had. */
export async function resolveMoney(
  splitter: SplitterDoc,
  input: MoneyInput,
  existing?: { amount: number; original?: Original | null },
): Promise<Money> {
  const settlement = settlementCurrencyOf(splitter);
  const before = existing?.original ?? null;
  const requested = input.original === undefined ? before : input.original;

  if (!requested) {
    // Leaving a foreign currency needs the new amount; otherwise the old one can stay.
    const amount = input.amount ?? (before ? null : existing?.amount);
    if (!isPositiveAmount(amount)) throw badInput('The amount must be more than 0');
    return { amount };
  }

  const currency = requested.currency.trim().toUpperCase();
  if (!isCurrencyCode(currency)) throw badInput(`${currency} is not a currency code`);
  if (currency === settlement) {
    throw badInput(`An amount in ${settlement} goes in amount, not in original`);
  }
  if (!isPositiveAmount(requested.amount)) throw badInput('The amount must be more than 0');
  const original = { currency, amount: requested.amount };

  if (input.amount != null) {
    if (!isPositiveAmount(input.amount)) throw badInput('The amount must be more than 0');
    return { amount: input.amount, original };
  }
  if (existing && before && input.amount === undefined && sameOriginal(before, original)) {
    return {
      amount: existing.amount,
      original: {
        ...original,
        ...(before.rate && { rate: before.rate, rateDate: before.rateDate }),
      },
    };
  }

  const rate = await getExchangeRate(currency, settlement);
  if (!rate) {
    throw badInput(
      `There is no ${currency} exchange rate right now. Enter the ${settlement} amount.`,
    );
  }
  const amount = convertAmount(original.amount, currency, settlement, rate.rate);
  if (!isPositiveAmount(amount)) {
    throw badInput(
      amount > 0
        ? 'The amount is too large'
        : `That is less than the smallest ${settlement} amount (${currencyDecimals(settlement)} decimals)`,
    );
  }
  return { amount, original: { ...original, rate: rate.rate, rateDate: rate.date } };
}

/**
 * Parts of an exact split typed in the original currency, as settlement amounts. Each keeps what
 * was typed, so the split still holds when the exact total replaces the estimate.
 */
export function convertShares<T extends { amount: number }>(shares: T[], total: number) {
  const amounts = allocate(
    total,
    shares.map((s) => s.amount),
  );
  return shares.map((s, i) => ({ ...s, amount: amounts[i], originalAmount: s.amount }));
}
