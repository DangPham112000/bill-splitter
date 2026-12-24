import mongoose from 'mongoose';
import { GraphQLError } from 'graphql';
import type { Context } from '../auth.js';
import { callerDevice } from '../device.js';
import {
  MemberModel,
  PersonalExpenseModel,
  SplitterModel,
  type PersonalExpense,
} from '../models/index.js';
import { findReadable, formatDay, isDuplicateKey, saveOrBadInput } from './splitters.js';
import { isEstimated, resolveMoney, type Money, type MoneyInput } from './enteredMoney.js';
import {
  DAY_MS,
  RECENT_MS,
  expenseDetails,
  liveTransactions,
  moneyOf,
  myMember,
  similarText,
  type ExpenseDetailsInput,
} from './transactions.js';

/**
 * What each person spent on the trip just for themselves (DAN-135). Nobody else sees any of it,
 * the admin and treasurers included, and it never touches balances or settlement. It stays
 * editable on a locked splitter, since locking closes the group's books, not someone's own.
 */

type SplitterDoc = InstanceType<typeof SplitterModel>;
type MemberDoc = InstanceType<typeof MemberModel>;
export type PersonalExpenseDoc = InstanceType<typeof PersonalExpenseModel> & PersonalExpense;

type AddPersonalInput = ExpenseDetailsInput & MoneyInput & { requestId?: string | null };

type OwnScope = {
  splitterId: mongoose.Types.ObjectId;
  userId: string | null;
  memberId?: mongoose.Types.ObjectId;
  createdByDeviceId?: string;
};

const notFound = () =>
  new GraphQLError('Personal expense not found', { extensions: { code: 'NOT_FOUND' } });

/**
 * The filter for the caller's own personal expenses; every read and write goes through it.
 *
 * Anyone with the join link can pick any name, so a name alone proves nothing. An account sees
 * what belongs to it, on any device. Without a linked account, a device sees only what was added
 * on it under the name it uses now.
 */
async function ownScope(
  splitter: SplitterDoc,
  me: MemberDoc,
  context: Context,
): Promise<OwnScope | null> {
  const { clerkId, deviceId } = context;
  if (clerkId && me.userId === clerkId) {
    // What this device added under the same name while signed out joins the account. Entries from
    // other devices stay where they are, because this account may not be who added them.
    if (deviceId) {
      await PersonalExpenseModel.updateMany(
        {
          splitterId: splitter._id,
          memberId: me._id,
          createdByDeviceId: deviceId,
          userId: null,
        },
        { $set: { userId: clerkId } },
      );
    }
    return { splitterId: splitter._id, userId: clerkId };
  }
  if (!deviceId) return null;
  return {
    splitterId: splitter._id,
    userId: null,
    memberId: me._id,
    createdByDeviceId: deviceId,
  };
}

/** One of the caller's own; someone else's is "not found", like one that does not exist. */
export async function findOwnExpense(id: string, context: Context, { deleted = false } = {}) {
  const found = mongoose.isValidObjectId(id)
    ? await PersonalExpenseModel.findById(id).select('splitterId')
    : null;
  if (!found) throw notFound();
  const splitter = await findReadable(found.splitterId.toString(), context).catch(() => {
    throw notFound();
  });
  const me = await myMember(splitter, context);
  const scope = me && (await ownScope(splitter, me, context));
  const expense =
    scope &&
    (await PersonalExpenseModel.findOne({
      ...scope,
      _id: found._id,
      deletedAt: deleted ? { $ne: null } : null,
    }));
  if (!expense) throw notFound();
  return { expense: expense as PersonalExpenseDoc, splitter };
}

/** The caller's own live personal expenses, newest first. */
async function ownExpenses(
  splitter: SplitterDoc,
  me: MemberDoc,
  context: Context,
): Promise<PersonalExpenseDoc[]> {
  const scope = await ownScope(splitter, me, context);
  if (!scope) return [];
  return PersonalExpenseModel.find({ ...scope, deletedAt: null }).sort({ date: -1, createdAt: -1 });
}

const createdAtOf = (expense: PersonalExpenseDoc) =>
  (expense as unknown as { createdAt: Date }).createdAt;

const sameMoney = (a: PersonalExpenseDoc, b: Money) =>
  a.original || b.original
    ? a.original?.currency === b.original?.currency && a.original?.amount === b.original?.amount
    : a.amount === b.amount;

/** The caller's own personal expenses that look like this one, as findDuplicateExpenses does. */
export async function findDuplicatePersonalExpenses(
  splitter: SplitterDoc,
  expense: Money & { description: string; date: Date },
  context: Context,
  excludeId?: mongoose.Types.ObjectId,
): Promise<PersonalExpenseDoc[]> {
  const me = await myMember(splitter, context);
  if (!me) return [];
  const recent = Date.now() - RECENT_MS;
  return (await ownExpenses(splitter, me, context)).filter(
    (e) =>
      sameMoney(e, expense) &&
      !excludeId?.equals(e._id) &&
      Math.abs(e.date.getTime() - expense.date.getTime()) <= DAY_MS &&
      (similarText(e.description, expense.description) || createdAtOf(e).getTime() > recent),
  );
}

/** What the splitter cost the caller: their personal expenses plus their part of the group's. */
export async function mySpending(splitter: SplitterDoc, context: Context) {
  const me = await myMember(splitter, context);
  if (!me) return null;
  const [expenses, transactions] = await Promise.all([
    ownExpenses(splitter, me, context),
    liveTransactions(splitter._id),
  ]);

  const categories = new Map<
    string | null,
    { category: string | null; personal: number; groupShare: number }
  >();
  const add = (
    category: string | null | undefined,
    kind: 'personal' | 'groupShare',
    amount: number,
  ) => {
    const key = category ?? null;
    const row = categories.get(key) ?? { category: key, personal: 0, groupShare: 0 };
    row[kind] += amount;
    categories.set(key, row);
  };

  let personal = 0;
  for (const expense of expenses) {
    personal += expense.amount;
    add(expense.category, 'personal', expense.amount);
  }
  let groupShare = 0;
  for (const transaction of transactions) {
    if (transaction.type !== 'expense') continue;
    const mine = transaction.split?.participants.find((p) => p.memberId.equals(me._id))?.amount;
    if (!mine) continue;
    groupShare += mine;
    add(transaction.category, 'groupShare', mine);
  }

  return {
    total: personal + groupShare,
    personal,
    groupShare,
    byCategory: [...categories.values()].sort(
      (a, b) => b.personal + b.groupShare - (a.personal + a.groupShare),
    ),
    expenses,
  };
}

export const personalExpenseResolvers = {
  Mutation: {
    addPersonalExpense: async (
      _parent: unknown,
      { splitterId, input }: { splitterId: string; input: AddPersonalInput },
      context: Context,
    ) => {
      const splitter = await findReadable(splitterId, context);
      const me = await myMember(splitter, context);
      if (!me) {
        throw new GraphQLError('Join this splitter before adding your own expenses', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      const device = await callerDevice(context);
      const requestId = input.requestId || undefined;
      const sameRequest = async () => {
        const scope = requestId ? await ownScope(splitter, me, context) : null;
        return scope && PersonalExpenseModel.findOne({ ...scope, requestId, deletedAt: null });
      };
      const repeated = await sameRequest();
      if (repeated) return repeated;

      const expense = new PersonalExpenseModel({
        ...expenseDetails(input),
        ...(await resolveMoney(splitter, input)),
        splitterId: splitter._id,
        memberId: me._id,
        userId: context.clerkId && me.userId === context.clerkId ? context.clerkId : null,
        createdByDeviceId: device.deviceId,
        requestId,
      });
      try {
        await saveOrBadInput(() => expense.save());
      } catch (error) {
        // The same request arrived twice at once, and the other one was saved.
        const saved = isDuplicateKey(error) ? await sameRequest() : null;
        if (saved) return saved;
        throw error;
      }
      return expense;
    },

    updatePersonalExpense: async (
      _parent: unknown,
      { id, input }: { id: string; input: Partial<ExpenseDetailsInput> & MoneyInput },
      context: Context,
    ) => {
      const { expense, splitter } = await findOwnExpense(id, context);
      const money = await resolveMoney(splitter, input, moneyOf(expense));
      // Undefined clears category and note.
      expense.set(
        expenseDetails({
          description: input.description ?? expense.description,
          date: input.date ?? formatDay(expense.date),
          category: input.category !== undefined ? input.category : expense.category,
          note: input.note !== undefined ? input.note : expense.note,
        }),
      );
      expense.set({ amount: money.amount });
      expense.set('original', money.original);
      await saveOrBadInput(() => expense.save());
      return expense;
    },

    /** A soft delete, like deleteExpense; restorePersonalExpense undoes it. */
    deletePersonalExpense: async (_parent: unknown, { id }: { id: string }, context: Context) => {
      const { expense, splitter } = await findOwnExpense(id, context);
      expense.deletedAt = new Date();
      await expense.save();
      return splitter;
    },

    restorePersonalExpense: async (_parent: unknown, { id }: { id: string }, context: Context) => {
      const { expense, splitter } = await findOwnExpense(id, context, { deleted: true });
      expense.deletedAt = null;
      await expense.save();
      return splitter;
    },
  },

  Splitter: {
    mySpending: (splitter: SplitterDoc, _args: unknown, context: Context) =>
      mySpending(splitter, context),
  },

  PersonalExpense: {
    id: (expense: PersonalExpenseDoc) => expense._id.toString(),
    date: (expense: PersonalExpenseDoc) => formatDay(expense.date),
    original: (expense: PersonalExpenseDoc) => expense.original ?? null,
    estimated: (expense: PersonalExpenseDoc) => isEstimated(moneyOf(expense)),
  },
};
