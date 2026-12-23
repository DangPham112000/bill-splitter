import { Link, useParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { ExpenseForm } from '../components/ExpenseForm';
import { EditBlockedMessage } from '../components/EditBlockedDialog';
import { Card, EmptyState, Loading } from '../components/ui';
import { GET_SPLITTER, type Splitter } from '../graphql/splitters';
import { SPLITTER_EXPENSES, type Transaction } from '../graphql/transactions';
import { btn } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';

/** Change or delete an expense (DAN-47). The list only links here when it can be edited. */
export function EditExpensePage() {
  const { id, expenseId } = useParams();
  const { isLoaded } = useAuthState();
  const splitterQuery = useQuery<{ splitter: Splitter | null }>(GET_SPLITTER, {
    variables: { id },
    skip: !isLoaded,
  });
  // The form copies the expense once, so start from the server's latest, not the cached list.
  const expensesQuery = useQuery<{ splitter: { transactions: Transaction[] } | null }>(
    SPLITTER_EXPENSES,
    { variables: { id }, skip: !isLoaded, fetchPolicy: 'network-only' },
  );

  if (!isLoaded || splitterQuery.loading || expensesQuery.loading) return <Loading />;
  const splitter = splitterQuery.data?.splitter;
  const expense = expensesQuery.data?.splitter?.transactions.find(
    (t) => t.id === expenseId && t.type === 'expense',
  );
  const back = (
    <Link to={splitter ? `/s/${splitter.id}` : '/'} className={btn.secondary}>
      Back
    </Link>
  );
  if (!splitter?.me || !expense) {
    return (
      <Card>
        <EmptyState icon="🔍" title="Expense not found" action={back}>
          It may have been deleted.
        </EmptyState>
      </Card>
    );
  }
  if (!expense.canEdit) {
    return (
      <Card className="mx-auto flex w-full max-w-md flex-col gap-4 p-5">
        <EditBlockedMessage expense={expense} splitter={splitter} close={back} />
      </Card>
    );
  }
  return <ExpenseForm key={expense.id} splitter={splitter} me={splitter.me} expense={expense} />;
}
