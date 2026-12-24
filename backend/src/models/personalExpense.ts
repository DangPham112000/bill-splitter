import { Schema, model, type InferSchemaType } from 'mongoose';
import { isPositiveAmount } from './money.js';
import { originalAmountSchema } from './transaction.js';

/**
 * Money someone spent on a trip just for themselves (DAN-135), e.g. souvenirs. Private to that
 * person: it is a collection of its own, not a Transaction, so nothing that reads the group's
 * transactions, balances, settlement or audit log can ever include it. Only
 * graphql/personalExpenses.ts reads it, through `ownScope`.
 */
const personalExpenseSchema = new Schema(
  {
    splitterId: { type: Schema.Types.ObjectId, ref: 'Splitter', required: true },
    memberId: { type: Schema.Types.ObjectId, ref: 'Member', required: true },
    // The owner's Clerk user id. Null while it belongs to a name picked without signing in: then
    // only the device it was added on can see it.
    userId: { type: String, default: null },
    createdByDeviceId: { type: String, required: true },
    // In the splitter's settlement currency, in minor units.
    amount: {
      type: Number,
      required: true,
      validate: { validator: isPositiveAmount, message: 'amount must be a positive whole amount' },
    },
    // As on a transaction: what was paid in another currency.
    original: { type: originalAmountSchema },
    description: { type: String, trim: true, maxlength: 200, required: true },
    // One of EXPENSE_CATEGORIES in the shared package.
    category: { type: String, trim: true, maxlength: 50 },
    note: { type: String, trim: true, maxlength: 1000 },
    date: { type: Date, required: true },
    // Picked by the app that sent it, so its retry finds this entry instead of adding another.
    requestId: { type: String, maxlength: 100 },
    // Soft delete, for Undo.
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

personalExpenseSchema.index({ splitterId: 1, userId: 1, date: -1 });
personalExpenseSchema.index({ splitterId: 1, memberId: 1, createdByDeviceId: 1 });
personalExpenseSchema.index(
  { splitterId: 1, memberId: 1, requestId: 1 },
  {
    unique: true,
    partialFilterExpression: { requestId: { $type: 'string' }, deletedAt: null },
  },
);

export type PersonalExpense = InferSchemaType<typeof personalExpenseSchema>;
export const PersonalExpenseModel = model('PersonalExpense', personalExpenseSchema);
