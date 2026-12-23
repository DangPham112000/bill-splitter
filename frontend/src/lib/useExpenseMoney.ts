import { useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { convertAmount, isPositiveAmount, rescaleAmount } from '@bill-splitter/shared';
import type { Splitter } from '../graphql/splitters';
import { EXCHANGE_RATE, type ExchangeRateData, type ExpenseMoney } from '../graphql/money';

/**
 * The amount part of an expense form (DAN-113): what was paid, in any currency, and what that is
 * in the splitter's settlement currency. Until the exact amount charged is known, that is an
 * estimate from the daily rate, worked out the same way as on the server.
 */
export function useExpenseMoney(splitter: Splitter, expense?: ExpenseMoney) {
  const settlement = splitter.settlementCurrency;
  const original = expense?.original ?? null;
  const [currency, setCurrencyState] = useState(
    expense ? (original?.currency ?? settlement) : splitter.currency,
  );
  const [entered, setEntered] = useState<number | null>(
    original?.amount ?? expense?.amount ?? null,
  );
  const [exact, setExact] = useState<number | null>(
    expense && original && !expense.estimated ? expense.amount : null,
  );
  const foreign = currency !== settlement;

  const { data, loading } = useQuery<ExchangeRateData>(EXCHANGE_RATE, {
    variables: { from: currency, to: settlement },
    skip: !foreign,
  });

  // An estimate saved earlier stays as it is until the amount paid changes.
  const saved =
    expense?.estimated && original?.currency === currency && original.amount === entered
      ? { amount: expense.amount, rate: original.rate, date: original.rateDate }
      : null;
  const today = foreign ? data?.exchangeRate : null;
  const rate = saved?.rate && saved.date ? { rate: saved.rate, date: saved.date } : today;
  const converted =
    saved?.amount ??
    (entered && today ? convertAmount(entered, currency, settlement, today.rate) : null);
  const estimate = isPositiveAmount(converted) ? converted : null;
  const settled = foreign ? (exact ?? estimate) : entered;

  /** What stops the form from being saved, if anything. */
  const problem = !entered
    ? 'Enter the amount.'
    : settled
      ? null
      : loading
        ? 'Still getting the exchange rate. Try again in a moment.'
        : `Enter the amount in ${settlement} too.`;

  return {
    settlement,
    currency,
    foreign,
    entered,
    setEntered,
    exact,
    setExact,
    /** Changes the currency, keeping the number typed: 10 dong become 10 yuan. */
    setCurrency: (next: string) => {
      setCurrencyState(next);
      setEntered(entered && (rescaleAmount(entered, currency, next) || null));
      setExact(null);
    },
    rate: rate ?? null,
    loadingRate: loading,
    estimate,
    /** In the settlement currency: what the group splits. */
    settled,
    problem,
    /** The money fields of the add and update mutations. */
    input: () =>
      foreign
        ? {
            original: { currency, amount: entered },
            // Left out, the server keeps the estimate it has; null makes a new one.
            ...(exact ? { amount: exact } : saved ? {} : { amount: null }),
          }
        : { amount: entered, original: null },
  };
}

export type ExpenseMoneyState = ReturnType<typeof useExpenseMoney>;
