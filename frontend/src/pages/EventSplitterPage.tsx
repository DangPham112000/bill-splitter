import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useApolloClient, useMutation } from '@apollo/client/react';
import {
  DEFAULT_EMOJI,
  LINK_SPLITTER_TO_EVENT,
  MY_SPLITTERS,
  SPLITTERS_TO_LINK,
  SPLITTER_FOR_EVENT,
  formatDateRange,
  type Splitter,
} from '../graphql/splitters';
import { SignInPrompt } from '../components/SignInPrompt';
import { useAuthState } from '../lib/useAuthState';
import { Card, EmojiTile, EmptyState, Loading } from '../components/ui';
import { btn } from '../lib/styles';

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Where Event Manager's "Split costs" button lands (/events/:eventId). Opens the event's
 * splitter. The first time, it creates one from the event, unless the user already has a splitter
 * around the same days: then they choose between linking that one and creating a new one.
 */
export function EventSplitterPage() {
  const { isLoaded, isSignedIn } = useAuthState();
  if (!isLoaded) return null;
  if (!isSignedIn) {
    return (
      <div className="pt-6">
        <SignInPrompt message="Sign in with your Event Manager account to split costs for this event." />
      </div>
    );
  }
  return <OpenEventSplitter />;
}

function OpenEventSplitter() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const client = useApolloClient();
  const [error, setError] = useState<string | null>(null);
  // Splitters the user already made that may be this event's; asked about before creating one.
  const [candidates, setCandidates] = useState<Splitter[]>([]);
  const [splitterForEvent, { loading: opening }] = useMutation<{ splitterForEvent: Splitter }>(
    SPLITTER_FOR_EVENT,
    { refetchQueries: [MY_SPLITTERS] },
  );
  const [linkToEvent, { loading: linking }] = useMutation<{ linkSplitterToEvent: Splitter }>(
    LINK_SPLITTER_TO_EVENT,
  );
  // Run once, also under StrictMode's double effects; the backend copes with a second call anyway.
  const started = useRef(false);

  const openOrCreate = useCallback(async () => {
    try {
      const { data } = await splitterForEvent({
        variables: { eventManagerEventId: eventId, timeZone: browserTimeZone() },
      });
      if (data) navigate(`/s/${data.splitterForEvent.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [eventId, navigate, splitterForEvent]);

  const linkExisting = async (id: string) => {
    try {
      await linkToEvent({ variables: { id, eventManagerEventId: eventId } });
      navigate(`/s/${id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (started.current || !eventId) return;
    started.current = true;
    client
      .query<{ splittersToLink: Splitter[] }>({
        query: SPLITTERS_TO_LINK,
        variables: { eventManagerEventId: eventId, timeZone: browserTimeZone() },
        fetchPolicy: 'network-only',
      })
      .then(({ data }) => {
        if (data?.splittersToLink.length) setCandidates(data.splittersToLink);
        else return openOrCreate();
      })
      .catch((e: Error) => setError(e.message));
  }, [client, eventId, openOrCreate]);

  if (error) {
    return (
      <Card>
        <EmptyState
          icon="📅"
          title="Could not open this event's splitter"
          action={
            <Link to="/" className={btn.secondary}>
              Go to my splitters
            </Link>
          }
        >
          {error}
        </EmptyState>
      </Card>
    );
  }
  if (candidates.length) {
    const busy = opening || linking;
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Is one of these for this event?</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            This event has no splitter yet, but you already have{' '}
            {candidates.length === 1 ? 'one' : 'some'} around the same days. The one you pick is
            linked to the event, and Split costs opens it from now on.
          </p>
        </div>
        <Card>
          <ul className="divide-y divide-border">
            {candidates.map((splitter) => (
              <li key={splitter.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void linkExisting(splitter.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 disabled:opacity-60"
                >
                  <EmojiTile emoji={splitter.coverEmoji || DEFAULT_EMOJI[splitter.type]} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{splitter.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[
                        formatDateRange(splitter.startDate, splitter.endDate),
                        `${splitter.members.length} ${splitter.members.length === 1 ? 'member' : 'members'}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-primary">Use this one</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <button
          type="button"
          disabled={busy}
          onClick={() => void openOrCreate()}
          className={btn.secondary}
        >
          {opening ? 'Creating…' : 'Create a new splitter'}
        </button>
      </div>
    );
  }
  return <Loading label="Opening the splitter for this event…" />;
}
