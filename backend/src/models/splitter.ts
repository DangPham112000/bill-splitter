import { Schema, model, type InferSchemaType } from 'mongoose';
import { DEFAULT_CURRENCY, cleanName, currencyValidator } from './money.js';

export const SPLITTER_TYPES = ['trip', 'party', 'project', 'other'] as const;
export const SPLITTER_STATUSES = ['open', 'locked'] as const;

const splitterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    type: { type: String, enum: SPLITTER_TYPES, default: 'trip' },
    description: { type: String, trim: true, maxlength: 1000 },
    // Optional emoji shown on the splitter's card, e.g. "🏖️".
    coverEmoji: { type: String, trim: true, maxlength: 16 },
    startDate: { type: Date },
    endDate: { type: Date },
    // Preselected for each new expense, e.g. CNY for a trip to China. Any expense can use another
    // one, so this can change at any time.
    currency: {
      type: String,
      uppercase: true,
      default: DEFAULT_CURRENCY,
      validate: currencyValidator,
    },
    // The currency every `amount` and balance is in. Set at creation and never changed. Splitters
    // from before it existed have none and settle in `currency`: use settlementCurrencyOf().
    settlementCurrency: { type: String, uppercase: true, validate: currencyValidator },
    // Secret part of the join link. Regenerating it invalidates old links.
    inviteToken: { type: String, required: true },
    // The admin can turn the link off without changing it (DAN-36).
    joiningEnabled: { type: Boolean, default: true },
    hasInitialFund: { type: Boolean, default: false },
    // "locked" freezes transactions once the group has settled up.
    status: { type: String, enum: SPLITTER_STATUSES, default: 'open' },
    // The event in another ecosystem app this splitter is for (DAN-96). Only a reference: the
    // event's details may be copied once, at creation, and are not kept in sync.
    linkedEvent: {
      type: new Schema(
        {
          app: { type: String, enum: ['event-manager'], required: true },
          id: { type: String, required: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    // An Event Manager event an AI agent linked this splitter to. MCP requests carry no session
    // token, so the event could not be checked; it becomes linkedEvent when someone taking part
    // opens it through "Split costs" and the admin turns out to take part too.
    requestedEventId: { type: String },
    // Clerk user id of the signed-in creator (shared Clerk app; there is no User collection).
    adminUserId: { type: String, required: true },
  },
  { timestamps: true },
);

splitterSchema.pre('validate', function () {
  // Stored in NFC like member names, so "Đà Lạt" typed on any keyboard is the same text.
  if (this.name) this.name = cleanName(this.name);
  if (this.startDate && this.endDate && this.endDate < this.startDate) {
    this.invalidate('endDate', 'endDate must not be before startDate');
  }
});

splitterSchema.index({ inviteToken: 1 }, { unique: true });
splitterSchema.index({ adminUserId: 1, createdAt: -1 });
// One splitter per event, so Event Manager's "Split costs" button always opens the same one.
splitterSchema.index(
  { 'linkedEvent.app': 1, 'linkedEvent.id': 1 },
  { unique: true, partialFilterExpression: { 'linkedEvent.id': { $exists: true } } },
);

splitterSchema.index({ requestedEventId: 1 }, { sparse: true });

/** The currency a splitter's amounts, balances and transfers are in. */
export const settlementCurrencyOf = (splitter: {
  currency: string;
  settlementCurrency?: string | null;
}) => splitter.settlementCurrency ?? splitter.currency;

export type Splitter = InferSchemaType<typeof splitterSchema>;
export const SplitterModel = model('Splitter', splitterSchema);
