import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { GraphQLError } from 'graphql';
import { requireClerkId, requireSessionToken, type Context } from '../auth.js';
import { eventUrl, getEvent, listEvents, type EventManagerEvent } from '../eventManager.js';
import { findUser } from '../coreUsers.js';
import { roleOf } from '../permissions.js';
import { deviceMember, splittersJoinedOnDevice } from '../memberDevices.js';
import {
  cleanName,
  daysFromEvent,
  descriptionFromEvent,
  findSameName,
  splitterLookFromIcon,
} from '@bill-splitter/shared';
import {
  AuditLogModel,
  DEFAULT_CURRENCY,
  MemberDeviceModel,
  MemberModel,
  PersonalExpenseModel,
  SplitterModel,
  TransactionModel,
  isCurrencyCode,
  normalizeName,
} from '../models/index.js';

type SplitterDoc = InstanceType<typeof SplitterModel>;
type SplitterType = 'trip' | 'party' | 'project' | 'other';

interface LinkedMemberInput {
  name: string;
  clerkId: string;
}

interface CreateSplitterInput {
  name: string;
  description?: string | null;
  type?: SplitterType | null;
  coverEmoji?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  currency?: string | null;
  hasInitialFund?: boolean | null;
  adminName: string;
  memberNames?: string[] | null;
  eventManagerEventId?: string | null;
  linkedMembers?: LinkedMemberInput[] | null;
}

type UpdateSplitterInput = Partial<
  Omit<CreateSplitterInput, 'adminName' | 'memberNames' | 'eventManagerEventId' | 'linkedMembers'>
>;

const MAX_STARTING_MEMBERS = 100;

export const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

const notFound = () =>
  new GraphQLError('Splitter not found', { extensions: { code: 'NOT_FOUND' } });

/** Turn Mongoose validation errors into a message the form can show. */
export async function saveOrBadInput<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      throw badInput(
        Object.values(error.errors)
          .map((e) => e.message)
          .join('; '),
      );
    }
    throw error;
  }
}

/** 128 random bits, so a join link cannot be guessed: 22 base64url characters. */
const newInviteToken = () => randomBytes(16).toString('base64url');

const INVITE_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/** The splitter a join link points to, or null for a malformed or old (regenerated) token. */
export function findByInviteToken(token: string) {
  return INVITE_TOKEN.test(token) ? SplitterModel.findOne({ inviteToken: token }) : null;
}

export const countMembers = (splitterId: mongoose.Types.ObjectId) =>
  MemberModel.countDocuments({ splitterId, removedAt: null });

/** "2026-12-24" → a Date at UTC midnight. Null and empty clear the date. */
export function parseDay(value: string | null | undefined, field: string): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!date || date.toISOString().slice(0, 10) !== value) {
    throw badInput(`${field} must be a date like 2026-12-24`);
  }
  return date;
}

export const formatDay = (date: Date | null | undefined) =>
  date ? date.toISOString().slice(0, 10) : null;

function parseCurrency(value: string | null | undefined): string {
  const code = (value ?? DEFAULT_CURRENCY).trim().toUpperCase();
  if (!isCurrencyCode(code)) throw badInput(`${code} is not a currency code`);
  return code;
}

/**
 * Who may read a splitter: the admin, a member linked to the signed-in account, or a device that
 * picked a name through the join link (DAN-41).
 */
export async function canRead(splitter: SplitterDoc, context: Context): Promise<boolean> {
  const { clerkId } = context;
  if (clerkId) {
    if (splitter.adminUserId === clerkId) return true;
    if (await MemberModel.exists({ splitterId: splitter._id, userId: clerkId, removedAt: null })) {
      return true;
    }
  }
  return Boolean(await deviceMember(splitter._id, context.deviceId));
}

/**
 * Check the starting members tied to accounts: each must be an attendee of the event the splitter
 * is created from (so nobody can push a splitter into a stranger's list), and not the admin.
 */
function checkLinkedMembers(
  linked: LinkedMemberInput[],
  event: EventManagerEvent | null,
  adminClerkId: string,
): { displayName: string; userId: string }[] {
  if (!linked.length) return [];
  if (!event) throw badInput('Members can only be linked to accounts when an event is picked');
  const attendees = new Set(event.attendees.map((a) => a.user.id));
  const seen = new Set<string>();
  return linked.map(({ name, clerkId }) => {
    if (clerkId === adminClerkId) throw badInput('You are already in the splitter as its admin');
    if (!attendees.has(clerkId)) throw badInput(`${name} is not taking part in that event`);
    if (seen.has(clerkId)) throw badInput(`${name} is in the list twice`);
    seen.add(clerkId);
    const displayName = cleanName(name);
    if (!displayName) throw badInput('Every member needs a name');
    return { displayName, userId: clerkId };
  });
}

type StartingMember = { displayName: string; userId?: string };

/**
 * Save a splitter with its admin and starting members. The shared MongoDB is not a replica
 * set, so there are no transactions: a failure undoes the splitter by hand.
 */
async function insertSplitter(
  fields: Omit<ConstructorParameters<typeof SplitterModel>[0] & object, 'inviteToken'>,
  adminName: string,
  members: StartingMember[],
  deviceId: string | null,
): Promise<SplitterDoc> {
  const splitter = new SplitterModel({ ...fields, inviteToken: newInviteToken() });
  await saveOrBadInput(() => splitter.save());
  try {
    await saveOrBadInput(() =>
      MemberModel.insertMany([
        {
          splitterId: splitter._id,
          displayName: adminName,
          role: 'admin',
          userId: splitter.adminUserId,
          // So the join screen (DAN-41) offers the admin's name first on this device.
          createdByDeviceId: deviceId ?? undefined,
        },
        ...members.map((member) => ({ splitterId: splitter._id, ...member, role: 'member' })),
      ]),
    );
  } catch (error) {
    await MemberModel.deleteMany({ splitterId: splitter._id });
    await SplitterModel.deleteOne({ _id: splitter._id });
    throw error;
  }
  return splitter;
}

/** The event a splitter is for, also while an agent's link still waits to be confirmed. */
export const linkedEventId = (splitter: SplitterDoc): string | null =>
  splitter.linkedEvent?.id ?? splitter.requestedEventId ?? null;

const splitterOfEvent = (eventId: string) =>
  SplitterModel.findOne({ 'linkedEvent.app': 'event-manager', 'linkedEvent.id': eventId });

/**
 * The event's splitter: the linked one, or else one an agent asked to link (requestedEventId).
 * Such a request counts only if its admin takes part in the event, so nobody can take over the
 * splitter of a stranger's event by knowing its id.
 */
async function findEventSplitter(
  event: EventManagerEvent,
  clerkId: string,
): Promise<SplitterDoc | null> {
  const linked = await splitterOfEvent(event.id);
  if (linked) return linked;
  const people = [clerkId, ...event.attendees.map((a) => a.user.id)];
  return SplitterModel.findOne({
    requestedEventId: event.id,
    adminUserId: { $in: people },
  }).sort({ createdAt: 1 });
}

const MAX_EVENTS_PER_CALL = 1000;

/**
 * Which events have a splitter, without asking Event Manager about each one. A link still waiting
 * to be confirmed (requestedEventId) counts only for someone in that splitter: it was never
 * checked against the event, so anyone else must not see it as the event's.
 */
async function splittersOfEvents(eventIds: string[], context: Context) {
  requireClerkId(context);
  if (eventIds.length > MAX_EVENTS_PER_CALL) {
    throw badInput(`Ask about at most ${MAX_EVENTS_PER_CALL} events at a time`);
  }
  const [linked, requested] = await Promise.all([
    SplitterModel.find({ 'linkedEvent.app': 'event-manager', 'linkedEvent.id': { $in: eventIds } }),
    SplitterModel.find({ requestedEventId: { $in: eventIds } }).sort({ createdAt: 1 }),
  ]);
  const found = new Map<string, SplitterDoc | null>();
  for (const splitter of linked) {
    found.set(splitter.linkedEvent!.id, (await canRead(splitter, context)) ? splitter : null);
  }
  for (const splitter of requested) {
    const eventId = splitter.requestedEventId!;
    if (!found.has(eventId) && (await canRead(splitter, context))) found.set(eventId, splitter);
  }
  return [...found].map(([eventManagerEventId, splitter]) => ({ eventManagerEventId, splitter }));
}

const alreadyHasSplitter = (name: string) => badInput(`This event already has a splitter: ${name}`);

/** Link a splitter to an event the caller was checked to see. One splitter per event. */
async function linkEvent(splitter: SplitterDoc, eventId: string): Promise<SplitterDoc> {
  splitter.linkedEvent = { app: 'event-manager', id: eventId };
  splitter.requestedEventId = undefined;
  try {
    await splitter.save();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw alreadyHasSplitter((await splitterOfEvent(eventId))?.name ?? 'another one');
  }
  return splitter;
}

const EVENT_ID = /^[0-9a-f]{24}$/i;

/**
 * Check an event id from an agent, whose requests have no session token to read the event with.
 * Refuses an event that already has a splitter, as far as this user may know about it.
 */
async function checkRequestedEvent(eventId: string, clerkId: string, context: Context, self = '') {
  if (!EVENT_ID.test(eventId)) throw badInput('That is not an Event Manager event id');
  const existing =
    (await splitterOfEvent(eventId)) ??
    (await SplitterModel.findOne({ requestedEventId: eventId, adminUserId: clerkId }));
  if (!existing || existing._id.toString() === self) return;
  if (await canRead(existing, context)) throw alreadyHasSplitter(existing.name);
  throw badInput('This event already has a splitter, and the user is not in it yet');
}

/** The event's splitter, if this user is in it; otherwise say who can add them. */
async function openExisting(splitter: SplitterDoc, context: Context): Promise<SplitterDoc> {
  if (await canRead(splitter, context)) return splitter;
  const admin = await findUser(splitter.adminUserId);
  throw new GraphQLError(
    `This event already has a splitter, "${splitter.name}", and you are not in it yet. ` +
      `Ask ${admin?.name ?? 'its admin'} to add you.`,
    { extensions: { code: 'FORBIDDEN' } },
  );
}

/** Active members in the order the app lists them: the admin, treasurers, then by joining time. */
export async function activeMembers(splitterId: mongoose.Types.ObjectId) {
  const members = await MemberModel.find({ splitterId, removedAt: null }).sort({
    createdAt: 1,
    _id: 1,
  });
  const order = { admin: 0, treasurer: 1, member: 2 } as const;
  return members.sort((a, b) => order[a.role] - order[b.role]);
}

export const isDuplicateKey = (error: unknown) => (error as { code?: number })?.code === 11000;

/** A name not yet in `taken` (compared like the unique index does): "Minh", then "Minh 2". */
function uniqueName(name: string, taken: Set<string>): string {
  const base = cleanName(name).slice(0, 46) || 'Member';
  let candidate = base;
  for (let n = 2; taken.has(normalizeName(candidate)); n++) candidate = `${base} ${n}`;
  taken.add(normalizeName(candidate));
  return candidate;
}

/** YYYY-MM-DD of an instant in the user's time zone; Vietnam's when it is missing or unknown. */
function dayInZone(timeZone: string | null | undefined): (date: Date) => string {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'Asia/Ho_Chi_Minh' });
  } catch {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  }
  return (date) => format.format(date);
}

const cleanDescription = (value: string | null | undefined) => value?.trim() || undefined;

export async function findReadable(id: string, context: Context): Promise<SplitterDoc> {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const splitter = await SplitterModel.findById(id);
  if (!splitter || !(await canRead(splitter, context))) throw notFound();
  return splitter;
}

/** A splitter the caller administers; anyone else gets NOT_FOUND or FORBIDDEN. */
export async function findAdministered(id: string, context: Context): Promise<SplitterDoc> {
  const clerkId = requireClerkId(context);
  const splitter = await findReadable(id, context);
  if (splitter.adminUserId !== clerkId) {
    throw new GraphQLError('Only the admin can change this splitter', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  return splitter;
}

export const splitterResolvers = {
  Query: {
    // Signed in or not: a device that joined through the link sees those splitters too (DAN-39).
    mySplitters: async (_parent: unknown, _args: unknown, context: Context) => {
      const [linked, joined] = await Promise.all([
        context.clerkId
          ? MemberModel.find({ userId: context.clerkId, removedAt: null }).distinct('splitterId')
          : [],
        splittersJoinedOnDevice(context.deviceId),
      ]);
      const or: object[] = [{ _id: { $in: [...linked, ...joined] } }];
      if (context.clerkId) or.push({ adminUserId: context.clerkId });
      return SplitterModel.find({ $or: or }).sort({ createdAt: -1 });
    },

    splitter: (_parent: unknown, { id }: { id: string }, context: Context) =>
      findReadable(id, context),

    eventManagerEvents: (_parent: unknown, _args: unknown, context: Context) =>
      listEvents(requireSessionToken(context)),

    // Asked before "Split costs" creates a splitter, so one made by hand or by an agent is reused.
    splittersToLink: async (
      _parent: unknown,
      { eventManagerEventId, timeZone }: { eventManagerEventId: string; timeZone?: string | null },
      context: Context,
    ) => {
      const clerkId = requireClerkId(context);
      const event = await getEvent(requireSessionToken(context), eventManagerEventId);
      if (!event || (await findEventSplitter(event, clerkId))) return [];
      const days = daysFromEvent(event.startTime, event.endTime, dayInZone(timeZone));
      const unlinked = await SplitterModel.find({
        adminUserId: clerkId,
        linkedEvent: { $exists: false },
        requestedEventId: { $exists: false },
      }).sort({ createdAt: -1 });
      return unlinked.filter((splitter) => {
        if (normalizeName(splitter.name) === normalizeName(event.title)) return true;
        const start = formatDay(splitter.startDate ?? splitter.endDate);
        const end = formatDay(splitter.endDate ?? splitter.startDate);
        return Boolean(start && end && start <= days.endDate && end >= days.startDate);
      });
    },

    // Lets Event Manager show at a glance which events have a bill.
    splittersOfEvents: (
      _parent: unknown,
      { eventManagerEventIds }: { eventManagerEventIds: string[] },
      context: Context,
    ) => splittersOfEvents(eventManagerEventIds, context),

    // Public: holding the link is the permission. Shows only what the link preview shows.
    invite: async (_parent: unknown, { token }: { token: string }, context: Context) => {
      const splitter = await findByInviteToken(token);
      if (!splitter) return null;
      return {
        name: splitter.name,
        type: splitter.type,
        coverEmoji: splitter.coverEmoji ?? null,
        startDate: formatDay(splitter.startDate),
        endDate: formatDay(splitter.endDate),
        currency: splitter.currency,
        status: splitter.status,
        memberCount: await countMembers(splitter._id),
        joiningEnabled: splitter.joiningEnabled,
        splitterId: (await canRead(splitter, context)) ? splitter._id.toString() : null,
        // For InvitePreview.members, which lists names only while joining is open.
        splitter,
      };
    },
  },

  Mutation: {
    createSplitter: async (
      _parent: unknown,
      { input }: { input: CreateSplitterInput },
      context: Context,
    ) => {
      const clerkId = requireClerkId(context);

      const adminName = cleanName(input.adminName);
      if (!adminName) throw badInput('Enter your name in this splitter');
      const memberNames = (input.memberNames ?? []).map(cleanName).filter(Boolean);

      // Read the event live with the user's own token, so Event Manager checks they can see it.
      // An agent has no such token: its link waits in requestedEventId.
      const requestedEventId =
        input.eventManagerEventId && !context.sessionToken ? input.eventManagerEventId : undefined;
      if (requestedEventId) await checkRequestedEvent(requestedEventId, clerkId, context);
      const event =
        input.eventManagerEventId && !requestedEventId
          ? await getEvent(requireSessionToken(context), input.eventManagerEventId)
          : null;
      if (input.eventManagerEventId && !requestedEventId && !event) {
        throw badInput('That event was not found');
      }
      const existing = event ? await findEventSplitter(event, clerkId) : null;
      if (existing) throw alreadyHasSplitter(existing.name);
      const linkedMembers = checkLinkedMembers(input.linkedMembers ?? [], event, clerkId);

      if (memberNames.length + linkedMembers.length > MAX_STARTING_MEMBERS) {
        throw badInput(`Add at most ${MAX_STARTING_MEMBERS} members up front`);
      }

      // "Đăng" and "dang" are the same person to the group, so they clash.
      const clash = findSameName([
        adminName,
        ...linkedMembers.map((m) => m.displayName),
        ...memberNames,
      ]);
      if (clash) throw badInput(`"${clash.name}" is the same name as "${clash.sameAs}"`);

      return insertSplitter(
        {
          name: input.name,
          description: cleanDescription(input.description),
          type: input.type ?? 'trip',
          coverEmoji: input.coverEmoji?.trim() || undefined,
          startDate: parseDay(input.startDate, 'startDate'),
          endDate: parseDay(input.endDate, 'endDate'),
          currency: parseCurrency(input.currency),
          hasInitialFund: input.hasInitialFund ?? false,
          adminUserId: clerkId,
          linkedEvent: event ? { app: 'event-manager', id: event.id } : undefined,
          requestedEventId,
        },
        adminName,
        [...linkedMembers, ...memberNames.map((displayName) => ({ displayName }))],
        context.deviceId,
      );
    },

    splitterForEvent: async (
      _parent: unknown,
      { eventManagerEventId, timeZone }: { eventManagerEventId: string; timeZone?: string | null },
      context: Context,
    ) => {
      const clerkId = requireClerkId(context);
      const event = await getEvent(requireSessionToken(context), eventManagerEventId);
      if (!event) {
        throw new GraphQLError('That event does not exist, or you are not taking part in it', {
          extensions: { code: 'NOT_FOUND' },
        });
      }

      const existing = await findEventSplitter(event, clerkId);
      if (existing) {
        if (existing.requestedEventId === event.id) await linkEvent(existing, event.id);
        return openExisting(existing, context);
      }

      // Everyone who joined the event, linked to their account; "interested" people stay out.
      const me = event.attendees.find((a) => a.user.id === clerkId);
      const taken = new Set<string>();
      const adminName = uniqueName(
        me?.user.name || (await findUser(clerkId))?.name || 'Admin',
        taken,
      );
      const members = event.attendees
        .filter((a) => a.user.id !== clerkId && a.participation === 'JOINED')
        .slice(0, MAX_STARTING_MEMBERS)
        .map((a) => ({ displayName: uniqueName(a.user.name, taken), userId: a.user.id }));

      const dayOf = dayInZone(timeZone);
      const days = daysFromEvent(event.startTime, event.endTime, dayOf);
      const look = splitterLookFromIcon(event.icon);
      try {
        return await insertSplitter(
          {
            name: event.title.slice(0, 100),
            description: descriptionFromEvent(event) || undefined,
            type: look.type,
            coverEmoji: look.coverEmoji || undefined,
            startDate: parseDay(days.startDate, 'startDate'),
            endDate: parseDay(days.endDate, 'endDate'),
            currency: DEFAULT_CURRENCY,
            hasInitialFund: false,
            adminUserId: clerkId,
            linkedEvent: { app: 'event-manager', id: event.id },
          },
          adminName,
          members,
          context.deviceId,
        );
      } catch (error) {
        // Someone else (or a second click) created it a moment ago: open that one.
        const created = isDuplicateKey(error) ? await splitterOfEvent(event.id) : null;
        if (created) return openExisting(created, context);
        throw error;
      }
    },

    linkSplitterToEvent: async (
      _parent: unknown,
      { id, eventManagerEventId }: { id: string; eventManagerEventId?: string | null },
      context: Context,
    ) => {
      const clerkId = requireClerkId(context);
      const splitter = await findAdministered(id, context);

      if (!eventManagerEventId) {
        splitter.linkedEvent = undefined;
        splitter.requestedEventId = undefined;
        await splitter.save();
        return splitter;
      }
      if (splitter.linkedEvent?.id === eventManagerEventId) return splitter;

      if (!context.sessionToken) {
        await checkRequestedEvent(eventManagerEventId, clerkId, context, id);
        splitter.linkedEvent = undefined;
        splitter.requestedEventId = eventManagerEventId;
        await splitter.save();
        return splitter;
      }

      const event = await getEvent(context.sessionToken, eventManagerEventId);
      if (!event) throw badInput('That event was not found');
      const existing = await findEventSplitter(event, clerkId);
      if (existing && !existing._id.equals(splitter._id)) throw alreadyHasSplitter(existing.name);
      return linkEvent(splitter, event.id);
    },

    updateSplitter: async (
      _parent: unknown,
      { id, input }: { id: string; input: UpdateSplitterInput },
      context: Context,
    ) => {
      const splitter = await findAdministered(id, context);

      if (input.name != null) splitter.name = input.name;
      if (input.type != null) splitter.type = input.type;
      if (input.hasInitialFund != null) splitter.hasInitialFund = input.hasInitialFund;
      if ('description' in input) splitter.description = cleanDescription(input.description);
      if ('coverEmoji' in input) splitter.coverEmoji = input.coverEmoji?.trim() || undefined;
      if ('startDate' in input) splitter.startDate = parseDay(input.startDate, 'startDate');
      if ('endDate' in input) splitter.endDate = parseDay(input.endDate, 'endDate');

      let currencyChanged = false;
      if (input.currency != null) {
        const currency = parseCurrency(input.currency);
        currencyChanged = currency !== splitter.currency;
        // Amounts are stored in the currency's minor unit, so switching would change their value.
        const live = { splitterId: splitter._id, deletedAt: null };
        if (
          currencyChanged &&
          ((await TransactionModel.exists(live)) || (await PersonalExpenseModel.exists(live)))
        ) {
          // One message for both, so it does not say that someone has personal expenses.
          throw badInput('The currency cannot change while the splitter has amounts in it');
        }
        splitter.currency = currency;
      }

      if (currencyChanged) {
        await saveOrBadInput(() => splitter.validate());
        // Deleted expenses are only kept for Undo, which would bring them back in the wrong
        // currency. The audit log still has the group's.
        const deleted = { splitterId: splitter._id, deletedAt: { $ne: null } };
        await Promise.all([
          TransactionModel.deleteMany(deleted),
          PersonalExpenseModel.deleteMany(deleted),
        ]);
      }
      await saveOrBadInput(() => splitter.save());
      return splitter;
    },

    deleteSplitter: async (_parent: unknown, { id }: { id: string }, context: Context) => {
      const splitter = await findAdministered(id, context);
      const live = { splitterId: splitter._id, deletedAt: null };
      if ((await TransactionModel.exists(live)) || (await PersonalExpenseModel.exists(live))) {
        // One message for both, so it does not say that someone has personal expenses.
        throw badInput('Only a splitter with no expenses can be deleted');
      }
      const ofSplitter = { splitterId: splitter._id };
      // The splitter first: nobody can open or add to it while the rest is cleaned up.
      await SplitterModel.deleteOne({ _id: splitter._id });
      await Promise.all([
        MemberModel.deleteMany(ofSplitter),
        MemberDeviceModel.deleteMany(ofSplitter),
        TransactionModel.deleteMany(ofSplitter),
        PersonalExpenseModel.deleteMany(ofSplitter),
        AuditLogModel.deleteMany(ofSplitter),
      ]);
      return true;
    },

    regenerateInviteToken: async (_parent: unknown, { id }: { id: string }, context: Context) => {
      const splitter = await findAdministered(id, context);
      splitter.inviteToken = newInviteToken();
      await splitter.save();
      return splitter;
    },

    setJoiningEnabled: async (
      _parent: unknown,
      { id, enabled }: { id: string; enabled: boolean },
      context: Context,
    ) => {
      const splitter = await findAdministered(id, context);
      splitter.joiningEnabled = enabled;
      await splitter.save();
      return splitter;
    },
  },

  Splitter: {
    id: (splitter: SplitterDoc) => splitter._id.toString(),
    startDate: (splitter: SplitterDoc) => formatDay(splitter.startDate),
    endDate: (splitter: SplitterDoc) => formatDay(splitter.endDate),
    createdAt: (splitter: SplitterDoc) => splitter.createdAt.toISOString(),
    linkedEvent: (splitter: SplitterDoc) => {
      const id = linkedEventId(splitter);
      return id ? { app: 'event-manager', id, url: eventUrl(id) } : null;
    },
    isAdmin: (splitter: SplitterDoc, _args: unknown, context: Context) =>
      splitter.adminUserId === context.clerkId,
    myRole: (splitter: SplitterDoc, _args: unknown, context: Context) => roleOf(splitter, context),
    inviteToken: (splitter: SplitterDoc, _args: unknown, context: Context) =>
      splitter.adminUserId === context.clerkId ? splitter.inviteToken : null,
    members: (splitter: SplitterDoc) => activeMembers(splitter._id),
  },

  EventManagerEvent: {
    url: (event: EventManagerEvent) => eventUrl(event.id),
    attendees: (event: EventManagerEvent, _args: unknown, context: Context) =>
      event.attendees.map((a) => ({
        clerkId: a.user.id,
        name: a.user.name,
        participation: a.participation,
        isMe: a.user.id === context.clerkId,
      })),
  },

  Member: {
    id: (member: { _id: mongoose.Types.ObjectId }) => member._id.toString(),
    hasAccount: (member: { userId?: string | null }) => Boolean(member.userId),
  },
};
