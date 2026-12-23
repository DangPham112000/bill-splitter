import { useParams } from 'react-router';
import { useQuery } from '@apollo/client/react';
import { ExpenseForm } from '../components/ExpenseForm';
import { Card, EmptyState, Loading } from '../components/ui';
import { GET_SPLITTER, type Splitter } from '../graphql/splitters';
import { useAuthState } from '../lib/useAuthState';

export function AddExpensePage() {
  const { id } = useParams();
  const { isLoaded } = useAuthState();
  // Members who joined on this device add expenses signed out (DAN-41).
  const { data, loading } = useQuery<{ splitter: Splitter | null }>(GET_SPLITTER, {
    variables: { id },
    skip: !isLoaded,
  });

  if (!isLoaded || (loading && !data)) return <Loading />;
  const splitter = data?.splitter;
  if (!splitter) {
    return (
      <Card>
        <EmptyState icon="🔍" title="Splitter not found" />
      </Card>
    );
  }
  if (!splitter.me || splitter.status === 'locked') {
    return (
      <Card>
        <EmptyState icon="🔒" title="You can't add expenses here">
          {splitter.status === 'locked'
            ? 'This splitter is locked.'
            : 'Join this splitter with your name first.'}
        </EmptyState>
      </Card>
    );
  }
  return <ExpenseForm splitter={splitter} me={splitter.me} />;
}
