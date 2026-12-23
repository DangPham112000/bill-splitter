import { Link } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { EXPENSE_CATEGORIES, formatAmount, formatDay } from '@bill-splitter/shared';
import {
  MY_SPENDING,
  type MySpending as Spending,
  type MySpendingData,
  type PersonalExpense,
} from '../graphql/personalExpenses';
import type { Splitter } from '../graphql/splitters';
import { textWithoutLinks } from '../lib/links';
import { btn, cardClass } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';
import { EstimateNote, ExpenseAmount } from './ExpenseAmount';
import { NoteLinks } from './LinkedText';
import { Card, EmptyState, Icon, Loading, SectionTitle } from './ui';

const NO_CATEGORY = { label: 'No category', emoji: '🧾' };
const categoryOf = (id: string | null) =>
  EXPENSE_CATEGORIES.find((c) => c.id === id) ?? NO_CATEGORY;

const COST_TITLE: Record<Splitter['type'], string> = {
  trip: 'This trip cost you',
  party: 'This party cost you',
  project: 'This project cost you',
  other: 'This cost you',
};

/**
 * The "Only me" tab (DAN-135): what the trip cost this person, their own purchases plus their
 * part of the group's expenses, then the purchases. The server returns only the caller's own.
 */
export function MySpending({ splitter }: { splitter: Splitter }) {
  const { settlementCurrency: currency } = splitter;
  const { data, loading } = useQuery<MySpendingData>(MY_SPENDING, {
    variables: { id: splitter.id },
    fetchPolicy: 'no-cache',
  });
  if (loading && !data) return <Loading />;
  const spending = data?.splitter?.mySpending;
  if (!spending) return <p className="text-destructive">Could not load your spending.</p>;

  const addPath = `/s/${splitter.id}/personal/new`;
  const addButton = (
    <Link to={addPath} className={btn.primary}>
      <Icon name="plus" className="h-4 w-4" />
      Add personal expense
    </Link>
  );

  const days = new Map<string, PersonalExpense[]>();
  for (const e of spending.expenses) days.set(e.date, [...(days.get(e.date) ?? []), e]);

  return (
    <div className="flex flex-col gap-4 pb-20 lg:pb-0">
      <PrivacyNote splitter={splitter} />

      {spending.total > 0 && (
        <Summary spending={spending} title={COST_TITLE[splitter.type]} currency={currency} />
      )}

      <EstimateNote count={spending.expenses.filter((e) => e.estimated).length} />

      {spending.expenses.length === 0 ? (
        <Card>
          <EmptyState icon="🛍️" title="No personal expenses yet" action={addButton}>
            Add what you buy just for yourself, like souvenirs. It is not split with anyone.
          </EmptyState>
        </Card>
      ) : (
        <>
          {[...days].map(([day, list]) => (
            <section key={day} className="flex flex-col gap-2">
              <SectionTitle>{formatDay(day)}</SectionTitle>
              <ul className={`${cardClass} divide-y divide-border overflow-hidden`}>
                {list.map((expense) => (
                  <Row
                    key={expense.id}
                    expense={expense}
                    currency={currency}
                    path={`/s/${splitter.id}/personal/${expense.id}`}
                  />
                ))}
              </ul>
            </section>
          ))}
          {/* Floating on a phone, as on the Expenses tab. */}
          <Link
            to={addPath}
            aria-label="Add personal expense"
            className="glass-primary fixed right-5 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-30 flex h-14 w-14 items-center justify-center rounded-full text-primary-foreground transition-[filter,transform] hover:brightness-105 active:scale-95 lg:hidden"
          >
            <Icon name="plus" className="h-6 w-6" />
          </Link>
          <div className="hidden justify-end lg:flex">{addButton}</div>
        </>
      )}
    </div>
  );
}

/** Who can see this, and on which devices the person will find it again. */
function PrivacyNote({ splitter }: { splitter: Splitter }) {
  const { isSignedIn } = useAuthState();
  const hasAccount = splitter.me?.hasAccount;
  return (
    <p className="flex items-start gap-2 px-1 text-sm text-muted-foreground">
      <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        Only you can see this, not even the admin.
        {!(hasAccount && isSignedIn) &&
          (hasAccount
            ? ' Sign in to see what you saved with your account.'
            : ' It is kept on this device only, until you link your name to an account.')}
      </span>
    </p>
  );
}

function Summary({
  spending,
  title,
  currency,
}: {
  spending: Spending;
  title: string;
  currency: string;
}) {
  const { total, personal, groupShare, byCategory } = spending;
  const largest = Math.max(1, ...byCategory.map((c) => c.personal + c.groupShare));
  return (
    <section className={`${cardClass} flex flex-col gap-4 p-4 lg:p-5`}>
      <div>
        <p className="text-sm text-muted-foreground">{title}</p>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {formatAmount(total, currency)}
        </p>
      </div>
      <dl className="flex flex-col gap-1.5 text-sm">
        <Part color="bg-primary" label="Just for me" amount={personal} currency={currency} />
        <Part
          color="bg-primary/35"
          label="My part of group expenses"
          amount={groupShare}
          currency={currency}
        />
      </dl>
      <ul className="flex flex-col gap-3 border-t border-border pt-4" aria-label="By category">
        {byCategory.map((c) => {
          const { label, emoji } = categoryOf(c.category);
          const sum = c.personal + c.groupShare;
          return (
            <li key={c.category ?? 'none'} className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <span className="truncate">
                  <span aria-hidden>{emoji}</span> {label}
                </span>
                <span className="shrink-0 font-medium tabular-nums">
                  {formatAmount(sum, currency)}
                </span>
              </div>
              <div
                aria-hidden
                className="flex h-1.5 gap-0.5 overflow-hidden rounded-full"
                style={{ width: `${Math.max(2, (sum / largest) * 100)}%` }}
              >
                {c.personal > 0 && <span className="bg-primary" style={{ flexGrow: c.personal }} />}
                {c.groupShare > 0 && (
                  <span className="bg-primary/35" style={{ flexGrow: c.groupShare }} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Part({
  color,
  label,
  amount,
  currency,
}: {
  color: string;
  label: string;
  amount: number;
  currency: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${color}`} />
      <dt className="min-w-0 flex-1 text-muted-foreground">{label}</dt>
      <dd className="shrink-0 font-medium tabular-nums">{formatAmount(amount, currency)}</dd>
    </div>
  );
}

function Row({
  expense,
  currency,
  path,
}: {
  expense: PersonalExpense;
  currency: string;
  path: string;
}) {
  const note = textWithoutLinks(expense.note);
  return (
    <li>
      <Link
        to={path}
        className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        <span className="sr-only">Edit</span>
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-xl"
        >
          {categoryOf(expense.category).emoji}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block truncate font-medium">{expense.description}</span>
          {note && (
            <span className="line-clamp-2 break-words text-xs text-muted-foreground">{note}</span>
          )}
        </span>
        <span className="block shrink-0 text-right">
          <ExpenseAmount expense={expense} currency={currency} />
        </span>
        <Icon name="edit" className="h-4 w-4 shrink-0 text-muted-foreground/70" />
      </Link>
      <NoteLinks note={expense.note} />
    </li>
  );
}
