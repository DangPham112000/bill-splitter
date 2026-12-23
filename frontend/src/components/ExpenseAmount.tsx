import { formatAmount } from '@bill-splitter/shared';
import type { ExpenseMoney } from '../graphql/money';

/**
 * The amount in a list row: what was paid, and when that was in another currency, what it is in
 * the settlement currency underneath, "≈" while that is only an estimate.
 */
export function ExpenseAmount({ expense, currency }: { expense: ExpenseMoney; currency: string }) {
  const { original, amount, estimated } = expense;
  if (!original) {
    return (
      <span className="block font-semibold tabular-nums">{formatAmount(amount, currency)}</span>
    );
  }
  return (
    <>
      <span className="block font-semibold tabular-nums">
        {formatAmount(original.amount, original.currency)}
      </span>
      <span className="block text-sm text-muted-foreground tabular-nums">
        ({estimated && <span aria-label="about">≈ </span>}
        {formatAmount(amount, currency)})
      </span>
    </>
  );
}

/** Says that a total still contains estimates, so nobody settles up on them by accident. */
export function EstimateNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="px-1 text-sm text-muted-foreground">
      ≈ {count === 1 ? 'One amount is' : `${count} amounts are`} still estimated from the daily
      exchange rate. Open {count === 1 ? 'the expense' : 'an expense'} to enter what was really
      charged.
    </p>
  );
}
