import type { Context } from '../auth.js';
import { getHealth } from '../health.js';
import { findUser } from '../coreUsers.js';
import { getExchangeRate } from '../exchangeRates.js';
import { isCurrencyCode } from '../models/index.js';
import { formatDay, splitterResolvers } from './splitters.js';
import { deviceResolvers } from './devices.js';
import { memberResolvers } from './members.js';
import { transactionResolvers } from './transactions.js';
import { personalExpenseResolvers } from './personalExpenses.js';
import { joiningResolvers } from './joining.js';
import { apiKeyResolvers } from './apiKeys.js';

export const resolvers = {
  Query: {
    health: () => getHealth(),
    // No User table: the Clerk user id is the identity, details come from core.users (DAN-93).
    me: async (_parent: unknown, _args: unknown, context: Context) => {
      if (!context.clerkId) return null;
      return (
        (await findUser(context.clerkId)) ?? {
          clerkId: context.clerkId,
          email: null,
          name: null,
          avatar: null,
        }
      );
    },
    exchangeRate: (_parent: unknown, { from, to }: { from: string; to: string }) =>
      isCurrencyCode(from) && isCurrencyCode(to) ? getExchangeRate(from, to) : null,
    ...splitterResolvers.Query,
    ...deviceResolvers.Query,
    ...apiKeyResolvers.Query,
  },
  Mutation: {
    ...splitterResolvers.Mutation,
    ...deviceResolvers.Mutation,
    ...memberResolvers.Mutation,
    ...transactionResolvers.Mutation,
    ...personalExpenseResolvers.Mutation,
    ...joiningResolvers.Mutation,
    ...apiKeyResolvers.Mutation,
  },
  Splitter: {
    ...splitterResolvers.Splitter,
    ...transactionResolvers.Splitter,
    ...personalExpenseResolvers.Splitter,
  },
  ExchangeRate: { date: ({ date }: { date: Date }) => formatDay(date) },
  OriginalAmount: {
    rateDate: ({ rateDate }: { rateDate?: Date | null }) => (rateDate ? formatDay(rateDate) : null),
  },
  Transaction: transactionResolvers.Transaction,
  PersonalExpense: personalExpenseResolvers.PersonalExpense,
  Member: splitterResolvers.Member,
  EventManagerEvent: splitterResolvers.EventManagerEvent,
  InvitePreview: joiningResolvers.InvitePreview,
  JoinableMember: joiningResolvers.JoinableMember,
};
