import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { EXPENSE_CATEGORIES, formatAmount, formatDay } from '@bill-splitter/shared';
import {
  SPLITTER_EXPENSES,
  type MemberBalance,
  type MemberRef,
  type Transaction,
} from '../graphql/transactions';
import type { Splitter } from '../graphql/splitters';
import { textWithoutLinks } from '../lib/links';
import { btn, cardClass } from '../lib/styles';
import { EditBlockedDialog } from './EditBlockedDialog';
import { EstimateNote, ExpenseAmount } from './ExpenseAmount';
import { NoteLinks } from './LinkedText';
import { Card, EmptyState, Icon, Loading, SectionTitle } from './ui';

type Data = {
  splitter: {
    id: string;
    me: MemberRef | null;
    transactions: Transaction[];
    balances: { totalExpenses: number; members: MemberBalance[] };
  } | null;
};

const emojiOf = (category: string | null) =>
  EXPENSE_CATEGORIES.find((c) => c.id === category)?.emoji ?? '🧾';

/** The Expenses tab (DAN-43): totals, then every expense grouped by day, newest first. */
export function ExpenseList({
  splitter: details,
  canAdd,
}: {
  splitter: Splitter;
  canAdd: boolean;
}) {
  const { id: splitterId, settlementCurrency: currency } = details;
  const [blocked, setBlocked] = useState<Transaction | null>(null);
  const closeBlocked = useCallback(() => setBlocked(null), []);
  const { data, loading } = useQuery<Data>(SPLITTER_EXPENSES, {
    variables: { id: splitterId },
    // Show the cached list at once, then what this or another device has changed since.
    fetchPolicy: 'cache-and-network',
  });
  if (loading && !data) return <Loading />;
  const splitter = data?.splitter;
  if (!splitter) return <p className="text-destructive">Could not load the expenses.</p>;

  const me = splitter.me;
  const expenses = splitter.transactions.filter((t) => t.type === 'expense');
  const myShare = me ? splitter.balances.members.find((b) => b.member.id === me.id)?.share : null;

  const addButton = canAdd && (
    <Link to={`/s/${splitterId}/expenses/new`} className={btn.primary}>
      <Icon name="plus" className="h-4 w-4" />
      Add expense
    </Link>
  );

  if (expenses.length === 0) {
    return (
      <Card>
        <EmptyState icon="🧾" title="No expenses yet" action={addButton}>
          Each person adds what they paid for the group from their own phone.
        </EmptyState>
      </Card>
    );
  }

  const days = new Map<string, Transaction[]>();
  for (const t of expenses) days.set(t.date, [...(days.get(t.date) ?? []), t]);

  return (
    <div className="flex flex-col gap-4 pb-20 lg:pb-0">
      <div className="grid grid-cols-2 gap-3">
        <Total label="My expenses" amount={myShare ?? 0} currency={currency} />
        <Total
          label="Total expenses"
          amount={splitter.balances.totalExpenses}
          currency={currency}
        />
      </div>

      <EstimateNote count={expenses.filter((t) => t.estimated).length} />

      {[...days].map(([day, list]) => (
        <section key={day} className="flex flex-col gap-2">
          <SectionTitle>{formatDay(day)}</SectionTitle>
          <ul className={`${cardClass} divide-y divide-border overflow-hidden`}>
            {list.map((t) => (
              <ExpenseRow
                key={t.id}
                expense={t}
                me={me}
                currency={currency}
                editPath={`/s/${splitterId}/expenses/${t.id}`}
                onBlocked={setBlocked}
              />
            ))}
          </ul>
        </section>
      ))}

      {blocked && <EditBlockedDialog expense={blocked} splitter={details} onClose={closeBlocked} />}

      {/* Floating on a phone, like the add button of an expense app. */}
      {addButton && (
        <Link
          to={`/s/${splitterId}/expenses/new`}
          aria-label="Add expense"
          className="glass-primary fixed right-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-30 flex h-14 w-14 items-center justify-center rounded-full text-primary-foreground transition-[filter,transform] hover:brightness-105 active:scale-95 lg:hidden"
        >
          <Icon name="plus" className="h-6 w-6" />
        </Link>
      )}
      {addButton && <div className="hidden justify-end lg:flex">{addButton}</div>}
    </div>
  );
}

function Total({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <div className={`${cardClass} px-4 py-3`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{formatAmount(amount, currency)}</p>
    </div>
  );
}

function ExpenseRow({
  expense,
  me,
  currency,
  editPath,
  onBlocked,
}: {
  expense: Transaction;
  me: MemberRef | null;
  currency: string;
  editPath: string;
  onBlocked: (expense: Transaction) => void;
}) {
  const payer = expense.paidFromFund
    ? 'the fund'
    : expense.paidBy?.id === me?.id
      ? 'you'
      : (expense.paidBy?.displayName ?? 'someone');
  const participants = expense.split?.participants ?? [];
  const mine = participants.find((p) => p.member.id === me?.id)?.amount;
  const split =
    participants.length === 1
      ? `for ${participants[0].member.id === me?.id ? 'you' : participants[0].member.displayName}`
      : `split ${participants.length} ways`;

  const note = textWithoutLinks(expense.note);

  const content = (
    <>
      <span
        aria-hidden
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-xl"
      >
        {emojiOf(expense.category)}
      </span>
      <span className="block min-w-0 flex-1">
        <span className="block truncate font-medium">{expense.description}</span>
        <span className="block truncate text-sm text-muted-foreground">
          Paid by {payer} · {split}
        </span>
        {note && (
          <span className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">
            {note}
          </span>
        )}
      </span>
      <span className="block shrink-0 text-right">
        <ExpenseAmount expense={expense} currency={currency} />
        {mine !== undefined && (
          <span className="block text-xs text-muted-foreground tabular-nums">
            Your part {formatAmount(mine, currency)}
          </span>
        )}
      </span>
      <Icon
        name={expense.canEdit ? 'edit' : 'lock'}
        className="h-4 w-4 shrink-0 text-muted-foreground/70"
      />
    </>
  );

  // Tapping a row edits it, or says why this device cannot (DAN-47).
  const rowClass =
    'flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none';
  return (
    <li>
      {expense.canEdit ? (
        <Link to={editPath} className={rowClass}>
          <span className="sr-only">Edit</span>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={() => onBlocked(expense)} className={rowClass}>
          <span className="sr-only">Why this can&apos;t be changed:</span>
          {content}
        </button>
      )}
      <NoteLinks note={expense.note} />
    </li>
  );
}
