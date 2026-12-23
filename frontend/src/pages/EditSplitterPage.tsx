import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  DELETE_SPLITTER,
  EVENT_MANAGER_EVENTS,
  GET_SPLITTER,
  LINK_SPLITTER_TO_EVENT,
  MY_SPLITTERS,
  UPDATE_SPLITTER,
  type EventManagerEvent,
  type Splitter,
} from '../graphql/splitters';
import { EventPicker } from '../components/EventPicker';
import { SplitterForm } from '../components/SplitterForm';
import { hasOptionalValues, type SplitterFormValues } from '../lib/splitterForm';
import { SignInPrompt } from '../components/SignInPrompt';
import { Icon, Loading } from '../components/ui';
import { btn } from '../lib/styles';
import { useAuthState } from '../lib/useAuthState';

export function EditSplitterPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAuthState();
  const [error, setError] = useState<string | null>(null);
  const { data, loading } = useQuery<{ splitter: Splitter | null }>(GET_SPLITTER, {
    variables: { id },
    skip: !isSignedIn,
  });
  const events = useQuery<{ eventManagerEvents: EventManagerEvent[] }>(EVENT_MANAGER_EVENTS, {
    skip: !isSignedIn,
  });
  // null until another event is picked; '' unlinks.
  const [pickedEventId, setPickedEventId] = useState<string | null>(null);
  const [updateSplitter, { loading: saving }] = useMutation(UPDATE_SPLITTER);
  const [linkToEvent, { loading: linking }] = useMutation(LINK_SPLITTER_TO_EVENT);
  const [deleteSplitter, { loading: deleting }] = useMutation(DELETE_SPLITTER, {
    refetchQueries: [MY_SPLITTERS],
  });
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (!isLoaded || loading) return <Loading />;
  if (!isSignedIn) return <SignInPrompt message="Sign in to edit this splitter." />;
  const splitter = data?.splitter;
  if (!splitter?.isAdmin) {
    return <p className="pt-6 text-muted-foreground">Only the admin can edit this splitter.</p>;
  }

  const linkedEventId = splitter.linkedEvent?.id ?? '';
  const eventId = pickedEventId ?? linkedEventId;

  const initial: SplitterFormValues = {
    name: splitter.name,
    description: splitter.description ?? '',
    type: splitter.type,
    coverEmoji: splitter.coverEmoji ?? '',
    startDate: splitter.startDate ?? '',
    endDate: splitter.endDate ?? '',
    currency: splitter.currency,
    hasInitialFund: splitter.hasInitialFund,
  };

  const submit = async (values: SplitterFormValues) => {
    setError(null);
    try {
      if (eventId !== linkedEventId) {
        await linkToEvent({
          variables: { id: splitter.id, eventManagerEventId: eventId || null },
        });
      }
      await updateSplitter({
        variables: {
          id: splitter.id,
          input: {
            name: values.name,
            description: values.description || null,
            type: values.type,
            coverEmoji: values.coverEmoji || null,
            startDate: values.startDate || null,
            endDate: values.endDate || null,
            currency: values.currency,
            hasInitialFund: values.hasInitialFund,
          },
        },
      });
      navigate(`/s/${splitter.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    const others = splitter.members.length - 1;
    const ok = window.confirm(
      `Delete “${splitter.name}”?${
        others ? ` ${others} other ${others === 1 ? 'member' : 'members'} will lose it too.` : ''
      } Its join link stops working. This cannot be undone.`,
    );
    if (!ok) return;
    setDeleteError(null);
    try {
      await deleteSplitter({ variables: { id: splitter.id } });
      navigate('/', { replace: true });
    } catch (e) {
      setDeleteError((e as Error).message);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-1">
        <Link to={`/s/${splitter.id}`} aria-label="Back" className={`${btn.icon} -ml-2`}>
          <Icon name="back" />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Edit splitter</h1>
      </div>
      <EventPicker
        mode="link"
        events={events.data?.eventManagerEvents}
        loading={events.loading}
        failed={Boolean(events.error)}
        value={eventId}
        onChange={setPickedEventId}
      />
      <SplitterForm
        initial={initial}
        optionsForm="edit"
        startOptionsOpen={hasOptionalValues(initial)}
        currencyHint="Can be changed only while there are no amounts in the splitter."
        submitLabel="Save"
        submitting={saving || linking}
        error={error}
        onSubmit={submit}
      />
      <div className="flex flex-col items-start gap-2 px-1">
        <button
          type="button"
          onClick={() => void remove()}
          disabled={deleting}
          className={`${btn.secondary} text-destructive`}
        >
          {deleting ? 'Deleting…' : 'Delete splitter'}
        </button>
        <p className="text-xs text-muted-foreground">Only possible while it has no expenses.</p>
        {deleteError && (
          <p role="alert" className="text-sm text-destructive">
            {deleteError}
          </p>
        )}
      </div>
    </div>
  );
}
