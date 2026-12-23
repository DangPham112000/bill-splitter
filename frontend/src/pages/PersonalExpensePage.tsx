import { Link, useParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { PersonalExpenseForm } from '../components/PersonalExpenseForm';
import { Card, EmptyState, Loading } from '../components/ui';
import { MY_SPENDING, type MySpendingData } from '../graphql/personalExpenses';
import { GET_SPLITTER, type Splitter } from '../graphql/splitters';
import { btn } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';

/** Add a personal expense, or change the one in the address (DAN-135). */
export function PersonalExpensePage() {
  const { id, expenseId } = useParams();
  const { isLoaded } = useAuthState();
  const splitterQuery = useQuery<{ splitter: Splitter | null }>(GET_SPLITTER, {
    variables: { id },
    skip: !isLoaded,
  });
  const spendingQuery = useQuery<MySpendingData>(MY_SPENDING, {
    variables: { id },
    skip: !isLoaded || !expenseId,
    fetchPolicy: 'no-cache',
  });

  if (!isLoaded || splitterQuery.loading || spendingQuery.loading) return <Loading />;
  const splitter = splitterQuery.data?.splitter;
  if (!splitter?.me) {
    return (
      <Card>
        <EmptyState icon="🔒" title="You can't add expenses here">
          Join this splitter with your name first.
        </EmptyState>
      </Card>
    );
  }
  if (!expenseId) return <PersonalExpenseForm splitter={splitter} />;

  const expense = spendingQuery.data?.splitter?.mySpending?.expenses.find(
    (e) => e.id === expenseId,
  );
  if (!expense) {
    return (
      <Card>
        <EmptyState
          icon="🔍"
          title="Expense not found"
          action={
            <Link to={`/s/${splitter.id}?tab=me`} className={btn.secondary}>
              Back
            </Link>
          }
        >
          It may have been deleted, or it was added on another device.
        </EmptyState>
      </Card>
    );
  }
  return <PersonalExpenseForm key={expense.id} splitter={splitter} expense={expense} />;
}
