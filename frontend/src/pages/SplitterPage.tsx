import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@apollo/client/react';
import { currencySymbol } from '@bill-splitter/shared';
import {
  DEFAULT_EMOJI,
  GET_SPLITTER,
  LINK_MY_ACCOUNT,
  SPLITTER_TYPE_LABELS,
  formatDateRange,
  type Splitter,
} from '../graphql/splitters';
import { InvitePanel } from '../components/InvitePanel';
import { JoinByLink } from '../components/JoinByLink';
import { SignInPrompt } from '../components/SignInPrompt';
import { LinkedText } from '../components/LinkedText';
import { MemberList } from '../components/MemberList';
import { ExpenseList } from '../components/ExpenseList';
import { MySpending } from '../components/MySpending';
import { UndoDelete } from '../components/UndoDelete';
import { BalanceList } from '../components/BalanceList';
import { Card, EmojiTile, EmptyState, Icon, Loading } from '../components/ui';
import { inHomeScreenApp, openInSafari, useRefreshOnReturn } from '../lib/homeScreenApp';
import { btn } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';
import { useIsDesktop } from '../lib/useIsDesktop';

type Tab = 'expenses' | 'balances' | 'members' | 'me';

const TABS: { id: Tab; label: string; icon: 'receipt' | 'scale' | 'users' | 'lock' }[] = [
  { id: 'expenses', label: 'Expenses', icon: 'receipt' },
  { id: 'balances', label: 'Balances', icon: 'scale' },
  { id: 'members', label: 'Members', icon: 'users' },
  // Only the caller's own (DAN-135), so it needs a name here; the lock says it is private.
  { id: 'me', label: 'Only me', icon: 'lock' },
];

export function SplitterPage() {
  const { id } = useParams();
  const { isLoaded, isSignedIn } = useAuthState();
  useRefreshOnReturn();
  // Members who joined through the link on this device open it signed out (DAN-41).
  const { data, loading, error } = useQuery<{ splitter: Splitter | null }>(GET_SPLITTER, {
    variables: { id },
    skip: !isLoaded,
  });

  if (!isLoaded || (loading && !data)) return <Loading />;
  if (error || !data?.splitter) {
    return (
      <div className="flex flex-col gap-4">
        <Card>
          <EmptyState icon="🔍" title="Splitter not found">
            {isSignedIn
              ? 'This splitter does not exist, or you have not joined it. Open the invite link to join.'
              : 'You have not joined this splitter on this device. Open the invite link to pick your name.'}
          </EmptyState>
        </Card>
        {inHomeScreenApp() && <JoinByLink />}
        {!isSignedIn && (
          <SignInPrompt message="Is your name linked to an account? Sign in to open it." />
        )}
      </div>
    );
  }
  return <SplitterView splitter={data.splitter} />;
}

/**
 * Phone: header, then tabs for expenses, balances, members and the person's own spending.
 * Desktop: the same tabs without members on the left, the people (invite link and members) on the right.
 */
function SplitterView({ splitter }: { splitter: Splitter }) {
  const isDesktop = useIsDesktop();
  // In the address, so coming back from a form or reloading stays on the same tab.
  const [params, setParams] = useSearchParams();
  const setTab = (tab: Tab) =>
    setParams(tab === 'expenses' ? {} : { tab }, { replace: true, preventScrollReset: true });
  // The members tab does not exist on desktop, where members sit in the side column.
  const tabs = TABS.filter(
    (t) => (t.id !== 'members' || !isDesktop) && (t.id !== 'me' || splitter.me),
  );
  const shownTab = tabs.find((t) => t.id === params.get('tab'))?.id ?? 'expenses';

  const people = (
    <div className="flex flex-col gap-5">
      {splitter.inviteToken && (
        <InvitePanel
          splitterId={splitter.id}
          splitterName={splitter.name}
          token={splitter.inviteToken}
          joiningEnabled={splitter.joiningEnabled}
        />
      )}
      <MemberList
        splitterId={splitter.id}
        members={splitter.members}
        canManage={splitter.isAdmin && splitter.status === 'open'}
      />
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8">
      <div className="flex min-w-0 flex-col gap-4">
        <SplitterHeader splitter={splitter} />
        {splitter.canLinkAccount && splitter.me && (
          <LinkAccountBanner splitterId={splitter.id} name={splitter.me.displayName} />
        )}

        <div
          role="tablist"
          aria-label="Splitter sections"
          className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 lg:static lg:z-auto"
        >
          {/* On a phone the list scrolls under these tabs, so they need the more opaque glass. */}
          <div className="glass-strong flex rounded-full p-1 lg:glass">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={shownTab === t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-1 py-2 text-sm whitespace-nowrap sm:px-3 font-medium transition-colors ${
                  shownTab === t.id
                    ? 'glass-thumb text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {/* Four labels fill a phone's width, so only the private tab keeps its icon there. */}
                <Icon
                  name={t.icon}
                  className={
                    t.id === 'me' ? 'h-3.5 w-3.5 sm:h-4 sm:w-4' : 'hidden h-4 w-4 sm:block'
                  }
                />
                {t.label}
                {t.id === 'members' && (
                  <span className="hidden text-xs text-muted-foreground min-[400px]:inline">
                    {splitter.members.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div role="tabpanel">
          {shownTab === 'expenses' && (
            <ExpenseList
              splitter={splitter}
              canAdd={Boolean(splitter.me) && splitter.status === 'open'}
            />
          )}
          {shownTab === 'balances' && (
            <BalanceList
              splitterId={splitter.id}
              currency={splitter.settlementCurrency}
              members={splitter.members}
            />
          )}
          {shownTab === 'members' && people}
          {shownTab === 'me' && <MySpending splitter={splitter} />}
        </div>
      </div>

      <UndoDelete />
      {isDesktop && <aside className="sticky top-8">{people}</aside>}
    </div>
  );
}

/**
 * For someone who joined signed out (or left "Link this name to my account" unticked) and has
 * signed in since: one tap puts the splitter in My splitters on every device.
 */
function LinkAccountBanner({ splitterId, name }: { splitterId: string; name: string }) {
  const [link, { loading }] = useMutation(LINK_MY_ACCOUNT, { refetchQueries: ['MySplitters'] });
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await link({ variables: { splitterId } });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <p className="min-w-0 flex-1 text-sm">
        You joined as <strong>{name}</strong> on this device only. Link this name to your account to
        see this splitter in My splitters on every device you sign in on.
        {error && <span className="mt-1 block text-destructive">{error}</span>}
      </p>
      <button
        type="button"
        onClick={submit}
        disabled={loading}
        className={`${btn.primary} shrink-0 text-sm`}
      >
        {loading ? 'Linking…' : 'Link to my account'}
      </button>
    </Card>
  );
}

function SplitterHeader({ splitter }: { splitter: Splitter }) {
  const dates = formatDateRange(splitter.startDate, splitter.endDate);
  const meta = [
    SPLITTER_TYPE_LABELS[splitter.type],
    dates,
    `${splitter.currency} ${currencySymbol(splitter.currency)}`,
    splitter.currency !== splitter.settlementCurrency
      ? `settled in ${splitter.settlementCurrency} ${currencySymbol(splitter.settlementCurrency)}`
      : null,
    splitter.hasInitialFund ? 'Initial fund' : null,
  ].filter(Boolean);

  return (
    <header className="glass overflow-hidden rounded-3xl bg-gradient-to-br from-primary-soft to-transparent p-4 lg:p-6">
      <div className="flex items-center justify-between gap-2">
        <Link to="/" className={`${btn.ghost} -ml-2 px-2 py-1 text-sm lg:hidden`}>
          <Icon name="back" className="h-4 w-4" />
          Splitters
        </Link>
        {splitter.isAdmin && (
          <Link to={`/s/${splitter.id}/edit`} className={`${btn.small} ml-auto`}>
            <Icon name="edit" className="h-4 w-4" />
            Edit
          </Link>
        )}
      </div>

      <div className="mt-3 flex items-center gap-4 lg:mt-0">
        <EmojiTile emoji={splitter.coverEmoji || DEFAULT_EMOJI[splitter.type]} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words lg:text-3xl">
            {splitter.name}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{meta.join(' · ')}</p>
        </div>
      </div>

      {splitter.description && (
        <p className="mt-4 whitespace-pre-line break-words text-sm text-foreground/80">
          <LinkedText text={splitter.description} />
        </p>
      )}

      {(splitter.linkedEvent || splitter.myRole === 'treasurer') && (
        <div className="mt-4 flex flex-wrap gap-2">
          {splitter.linkedEvent && (
            <a
              href={splitter.linkedEvent.url}
              target="_blank"
              rel="noreferrer"
              onClick={openInSafari}
              className="glass inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium text-primary-soft-foreground hover:bg-card"
            >
              Open in Event Manager
              <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          )}
          {splitter.myRole === 'treasurer' && (
            <span className="rounded-full bg-warning-soft px-3 py-1 text-sm text-warning">
              You are a treasurer: you can change anyone's transactions and manage the fund.
            </span>
          )}
        </div>
      )}
    </header>
  );
}
