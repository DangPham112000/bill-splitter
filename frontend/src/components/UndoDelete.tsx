import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMutation } from '@apollo/client/react';
import { RESTORE_PERSONAL_EXPENSE } from '../graphql/personalExpenses';
import { RESTORE_EXPENSE } from '../graphql/transactions';
import type { DeletedExpense } from '../lib/deletedExpense';

const SHOWN_MS = 10_000;

/** "Deleted … Undo" at the bottom of the splitter page, right after deleting an expense. */
export function UndoDelete() {
  const { state, pathname, search } = useLocation();
  const deleted = (state as { deletedExpense?: DeletedExpense } | null)?.deletedExpense;
  const navigate = useNavigate();
  const [restore, { loading }] = useMutation(
    deleted?.personal ? RESTORE_PERSONAL_EXPENSE : RESTORE_EXPENSE,
    {
      // Whichever tab is open.
      refetchQueries: 'active',
    },
  );
  const [error, setError] = useState<string | null>(null);

  // Drop it from the history entry too, so Back or a reload does not offer it again.
  const dismiss = useCallback(
    () => navigate(pathname + search, { replace: true, state: null, preventScrollReset: true }),
    [navigate, pathname, search],
  );

  useEffect(() => {
    if (!deleted || loading) return;
    const timer = window.setTimeout(dismiss, SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [deleted, loading, dismiss]);

  if (!deleted) return null;

  const undo = async () => {
    setError(null);
    try {
      await restore({ variables: { id: deleted.id } });
      dismiss();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-foreground/95 px-4 py-3 text-sm text-background shadow-lg lg:bottom-6"
    >
      <span className={`min-w-0 flex-1 ${error ? '' : 'truncate'}`}>
        {error ?? `Deleted “${deleted.description}”`}
      </span>
      <button
        type="button"
        onClick={error ? dismiss : undo}
        disabled={loading}
        className="shrink-0 font-semibold underline underline-offset-4 disabled:opacity-60"
      >
        {error ? 'Close' : loading ? 'Restoring…' : 'Undo'}
      </button>
    </div>
  );
}
