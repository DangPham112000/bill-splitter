import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation } from '@apollo/client/react';
import { EXPENSE_CATEGORIES, formatAmount } from '@bill-splitter/shared';
import AmountInput from './AmountInput';
import { CategoryPicker } from './CategoryPicker';
import { MoreOptionsToggle, type DefaultItem } from './MoreOptions';
import { Field } from './SplitterForm';
import { Icon } from './ui';
import type { Splitter } from '../graphql/splitters';
import {
  ADD_PERSONAL_EXPENSE,
  DELETE_PERSONAL_EXPENSE,
  UPDATE_PERSONAL_EXPENSE,
  type PersonalExpense,
} from '../graphql/personalExpenses';
import type { DeletedExpense } from '../lib/deletedExpense';
import { dayLabel, useMoreOptions } from '../lib/moreOptions';
import { btn, cardClass, inputClass } from '../lib/styles';

/** Today on this device, as YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString('en-CA');

/**
 * Add or edit something bought just for yourself (DAN-135): the expense form without a payer or
 * a split. Same defaults as the MCP `add_personal_expense` tool.
 */
export function PersonalExpenseForm({
  splitter,
  expense,
}: {
  splitter: Splitter;
  expense?: PersonalExpense;
}) {
  const navigate = useNavigate();
  const back = `/s/${splitter.id}?tab=me`;
  const [amount, setAmount] = useState<number | null>(expense?.amount ?? null);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [category, setCategory] = useState<string | null>(expense?.category ?? null);
  const [date, setDate] = useState(() => expense?.date ?? today());
  const [note, setNote] = useState(expense?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const options = useMoreOptions('personalExpense', Boolean(expense?.category || expense?.note));

  const [add, { loading: adding }] = useMutation(ADD_PERSONAL_EXPENSE);
  const [update, { loading: updating }] = useMutation(UPDATE_PERSONAL_EXPENSE);
  const [remove, { loading: deleting }] = useMutation(DELETE_PERSONAL_EXPENSE);
  const saving = adding || updating;

  const categoryInfo = EXPENSE_CATEGORIES.find((c) => c.id === category);
  const summary: DefaultItem[] = [
    { key: 'owner', label: 'Just for you' },
    { key: 'currency', label: splitter.currency },
    { key: 'date', label: dayLabel(date), field: 'personal-date', hint: 'Change the date' },
  ];
  if (categoryInfo) {
    summary.push({
      key: 'category',
      label: `${categoryInfo.emoji} ${categoryInfo.label}`,
      field: 'personal-category',
      hint: 'Change the category',
    });
  }
  if (note.trim()) {
    summary.push({
      key: 'note',
      label: 'with a note',
      field: 'personal-note',
      hint: 'Edit the note',
    });
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!amount) return setError('Enter the amount.');
    if (!description.trim()) return setError('Say what it was for, e.g. "Quà lưu niệm".');
    const input = {
      amount,
      description: description.trim(),
      date,
      category,
      note: note.trim() || null,
    };
    try {
      if (expense) await update({ variables: { id: expense.id, input } });
      else await add({ variables: { splitterId: splitter.id, input } });
      navigate(back);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // No "Are you sure?": the splitter page offers Undo.
  const onDelete = async () => {
    if (!expense) return;
    setError(null);
    try {
      await remove({ variables: { id: expense.id } });
      const deletedExpense: DeletedExpense = {
        id: expense.id,
        description: expense.description,
        personal: true,
      };
      navigate(back, { state: { deletedExpense } });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-2xl flex-col gap-5 pb-24">
      <div className="flex items-center gap-1">
        <Link to={back} aria-label="Back" className={`${btn.icon} -ml-2`}>
          <Icon name="back" />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {expense ? 'Edit personal expense' : 'Personal expense'}
        </h1>
        <span className="ml-auto truncate text-sm text-muted-foreground">{splitter.name}</span>
      </div>

      <p className="-mt-2 flex items-center gap-2 px-1 text-sm text-muted-foreground">
        <Icon name="lock" className="h-4 w-4 shrink-0" />
        Only you can see this. It is not split with anyone.
      </p>

      <div className={`${cardClass} p-4`}>
        <AmountInput
          value={amount}
          onChange={setAmount}
          currency={splitter.currency}
          label="How much?"
          autoFocus={!expense}
          quickAdd={!expense}
        />
      </div>

      <Field label="What for?">
        <input
          className={inputClass}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Quà lưu niệm"
          maxLength={200}
          enterKeyHint="done"
        />
      </Field>

      <MoreOptionsToggle
        className={`${cardClass} px-4 py-3`}
        open={options.open}
        onOpenChange={options.setOpen}
        items={summary}
        onPick={options.reveal}
      />

      {options.open && (
        <>
          <CategoryPicker id="personal-category" value={category} onChange={setCategory} />
          <Field label="Date">
            <input
              id="personal-date"
              type="date"
              className={inputClass}
              value={date}
              onChange={(e) => setDate(e.target.value || today())}
            />
          </Field>
          <Field label="Note">
            <textarea
              id="personal-note"
              className={`${inputClass} min-h-20`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </Field>
        </>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      {expense && (
        <button
          type="button"
          onClick={onDelete}
          disabled={saving || deleting}
          className="self-center rounded-full px-4 py-2 font-medium text-destructive transition-colors hover:bg-destructive-soft disabled:opacity-50"
        >
          {deleting ? 'Deleting…' : 'Delete expense'}
        </button>
      )}

      {/* Stays in reach of the thumb on a phone. */}
      <div className="fixed inset-x-0 bottom-0 z-30 glass-strong rounded-none border-x-0 border-b-0 p-3 lg:static lg:border-0 lg:bg-none lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
        <button
          type="submit"
          disabled={saving || deleting}
          className={`${btn.primary} w-full py-3 text-base`}
        >
          {saving
            ? 'Saving…'
            : expense
              ? 'Save'
              : amount
                ? `Add ${formatAmount(amount, splitter.currency)}`
                : 'Add'}
        </button>
      </div>
    </form>
  );
}
