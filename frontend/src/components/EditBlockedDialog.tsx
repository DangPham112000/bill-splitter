import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatAmount, formatDay } from '@bill-splitter/shared';
import type { Splitter } from '../graphql/splitters';
import type { Transaction } from '../graphql/transactions';
import { btn } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';

type Props = { expense: Transaction; splitter: Splitter };

const TITLES = {
  locked: 'This splitter is locked',
  other_person: 'Someone else added this',
  other_device: 'Added on another device',
};

/** "Lan, Minh or Dang", for the people who can change any expense. */
const orList = (names: string[]) =>
  new Intl.ListFormat('en', { type: 'disjunction' }).format(names);

/**
 * Why this expense cannot be changed here, and who can change it (DAN-47), with a ready-made
 * message to send them. Shown instead of the edit form.
 */
export function EditBlockedMessage({ expense, splitter, close }: Props & { close: ReactNode }) {
  const { isSignedIn } = useAuthState();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const block = expense.editBlock ?? 'other_person';

  const treasurers = splitter.members.filter((m) => m.role === 'treasurer');
  const admin = splitter.members.find((m) => m.role === 'admin');
  const helpers = [
    ...treasurers.map((m) => `${m.displayName} (treasurer)`),
    ...(admin ? [`${admin.displayName} (admin)`] : []),
  ];
  const { label, nickname } = expense.addedOn;
  const device = nickname ? `${label} (“${nickname}”)` : label;
  const addedDay = formatDay(new Date(expense.createdAt).toLocaleDateString('en-CA'));
  const amount = expense.original
    ? formatAmount(expense.original.amount, expense.original.currency)
    : formatAmount(expense.amount, splitter.settlementCurrency);
  const request =
    `Hi! Could you change “${expense.description}” (${amount}, ${formatDay(expense.date)}) in ` +
    `“${splitter.name}” for me? ` +
    (block === 'other_device' ? 'I added it on another device. ' : '') +
    `It should be: … ${window.location.origin}/s/${splitter.id}/expenses/${expense.id}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(request);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (e.g. not HTTPS): show the text to copy by hand.
      setCopyFailed(true);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-2">
        <h2 id="edit-blocked-title" className="text-lg font-semibold">
          {TITLES[block]}
        </h2>
        <p className="text-sm text-muted-foreground">
          {expense.description} · {amount}
        </p>
        {block === 'locked' && (
          <p className="text-sm">Its expenses can&apos;t be changed or deleted.</p>
        )}
        {block === 'other_person' && (
          <p className="text-sm">
            <strong>{expense.createdBy.displayName}</strong> added this expense on {addedDay}. Only
            they can change it, or {orList(helpers)}.
          </p>
        )}
        {block === 'other_device' && (
          <>
            <p className="text-sm">
              {label === 'AI agent' ? (
                <>
                  Your AI agent added this expense on {addedDay}. You can only change it through the
                  agent, or ask {orList(helpers)}.
                </>
              ) : (
                <>
                  You added this expense on <strong>{device}</strong> on {addedDay}. You can only
                  change it from that device, or ask {orList(helpers)}.
                </>
              )}
            </p>
            {splitter.me?.hasAccount && !isSignedIn && (
              <p className="text-sm">
                Your name is linked to an account: sign in to it to change your expenses from any
                device.
              </p>
            )}
          </>
        )}
      </div>
      {copyFailed && (
        <p className="rounded-xl bg-muted px-3 py-2 text-sm break-words select-all">{request}</p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {close}
        {block !== 'locked' && (
          <button type="button" onClick={copy} className={btn.primary}>
            {copied ? 'Copied' : 'Copy a request'}
          </button>
        )}
      </div>
    </>
  );
}

export function EditBlockedDialog({ onClose, ...props }: Props & { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center backdrop-dim p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-blocked-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex w-full max-w-md flex-col gap-4 glass-popup rounded-3xl p-5">
        <EditBlockedMessage
          {...props}
          close={
            <button type="button" autoFocus onClick={onClose} className={btn.ghost}>
              Close
            </button>
          }
        />
      </div>
    </div>,
    document.body,
  );
}
