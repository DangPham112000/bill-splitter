# Data model

MongoDB collections, defined with Mongoose in [`backend/src/models/`](../backend/src/models/).

```
Splitter 1 ── * Member 1 ── * Transaction 1 ── * AuditLog
                                   │
Device (global, keyed by deviceId) ┘  createdByDeviceId / AuditLog.deviceId / MemberDevice
```

## Money and currencies

Two currencies matter in a splitter:

- `currency` is only what the form picks first for a new expense: THB for a Bangkok trip, CNY for a trip to China, VND unless chosen otherwise. The admin can change it at any time, and each expense can use any ISO 4217 currency.
- `settlementCurrency` is what every stored `amount`, balance and transfer is in. It is VND, set when the splitter is created, and never changes. Splitters from before the field existed settle in their `currency`; read it with `settlementCurrencyOf()`. `updateSplitter` writes it down before the first change of `currency`.

Every amount is an **integer in that currency's minor unit**: dong for VND (no decimals), satang for THB, fen for CNY. So 150,000 ₫ is stored as `150000` and 120.50 ฿ as `12050`. `currencyDecimals()` in [`shared/src/money.ts`](../shared/src/money.ts) gives the number of decimals for display and input. Validators reject anything that is not a safe non-negative integer, so no floats are ever stored. When a total has to be divided, use `splitEqually` / `splitByWeights`, which hand the leftover minor units to the first participants so the parts always add up to the total.

On screen, amounts use the Vietnamese number style in every currency: `formatAmount()` in [`shared/src/amountFormat.ts`](../shared/src/amountFormat.ts) turns `1250000` into `1.250.000 ₫` and `12050` THB into `120,50 ฿`, and `parseAmount()` reads what people type, including shorthands such as `50k` and `1.2tr`.

An expense paid in another currency (10 ¥ on a trip settled in VND) keeps what was paid in `original` and its cost in the settlement currency in `amount`. Balances and settlement only ever use `amount`.

**Estimated, then exact (DAN-111 to DAN-113).** What the bank really charges, fees included, is known only later. Until then `amount` is an estimate from the day's rate, and `original.rate` and `original.rateDate` record that rate. Entering the exact amount replaces `amount` and drops both, so `original.rate` being there is what "estimated" means. In the API:

- `original` without `amount`: estimate it. With `amount`: it is exact.
- On update, leaving both out keeps what is stored, a changed `original` estimates again, `amount: null` goes back to an estimate, and `original: null` means it was paid in the settlement currency.
- With no rate available, `amount` is required.

The rules are in `resolveMoney()` in [`backend/src/graphql/enteredMoney.ts`](../backend/src/graphql/enteredMoney.ts), shared by group and personal expenses. A stored estimate does not follow later rates.

**Rates.** [`backend/src/exchangeRates.ts`](../backend/src/exchangeRates.ts) reads open.er-api.com (free, no key, lists VND) about once a day and keeps the latest answer in the `ExchangeRates` collection, one document per base currency (`base`, `rates`, `publishedAt`, `nextUpdateAt`). If the provider is down the last known rates are used, with their date shown. Its terms ask for the link the form shows next to the rate.

## Splitter

A trip, party or project that people join.

| Field                  | Type                                      | Notes                                             |
| ---------------------- | ----------------------------------------- | ------------------------------------------------- |
| `name`                 | string                                    | Required, up to 100 characters                    |
| `description`          | string                                    | Optional, up to 1000 characters                   |
| `type`                 | `trip` \| `party` \| `project` \| `other` | Default `trip`                                    |
| `coverEmoji`           | string                                    | Optional, shown on the splitter's card            |
| `startDate`, `endDate` | Date                                      | Optional; `endDate` cannot be before `startDate`  |
| `currency`             | ISO 4217 code                             | Default `VND`; picked first for new expenses      |
| `settlementCurrency`   | ISO 4217 code                             | `VND`; amounts and balances use it, never changes |
| `inviteToken`          | string                                    | Secret part of the join link; unique              |
| `joiningEnabled`       | boolean                                   | Default `true`; the admin can turn the link off   |
| `hasInitialFund`       | boolean                                   | Whether the group pools money up front            |
| `status`               | `open` \| `locked`                        | Locked splitters accept no new transactions       |
| `adminUserId`          | string                                    | Clerk user id of the signed-in creator            |
| `linkedEvent`          | `{ app, id }`                             | Event Manager event it is for (DAN-96)            |
| `requestedEventId`     | string                                    | Event an AI agent linked it to, not yet checked   |

Indexes: `inviteToken` (unique), `adminUserId + createdAt`, `linkedEvent.app + linkedEvent.id` (unique: one splitter per event).

The join link is `/join/<inviteToken>` (DAN-36). The token is 128 random bits in base64url (22 characters). `regenerateInviteToken` replaces it, so old links stop working at once; `setJoiningEnabled` turns the link off without changing it. `invite(token)` is public and returns only what the link preview shows (name, type, emoji, dates, currency, member count), plus the splitter id when the caller can already open it.

`linkedEvent` is only a reference (`app` is `event-manager`). The event's title, description, dates and attendees are copied into the form once, when the splitter is created, and are not kept in sync. Event Manager's "Split costs" button opens `/events/:eventId`, which calls `splitterForEvent`: it returns the event's splitter, or creates it with the caller as admin and everyone who JOINED the event as linked members. Attendees the admin keeps (when creating from the form) become members with `userId` set to their Clerk id; the backend checks each one is an attendee of the event, read live from Event Manager with the admin's own session token.

A splitter made without picking an event can be linked later with `linkSplitterToEvent` (admin only; null unlinks), from the edit page or from "Split costs": before creating a splitter, `/events/:eventId` asks `splittersToLink` for the caller's own unlinked splitters with the same name or overlapping days, and offers them. Linking never changes members or details.

Event Manager marks the events that have a splitter by calling `splittersOfEvents(eventManagerEventIds)` with the user's session token (`http://bill-splitter-backend:4000/graphql` on the `ecosystem` network). It stores nothing, so linking, unlinking and deleting here show up there on the next load. Someone who is not in the splitter learns only that there is one.

MCP requests have no session token to read the event with, so `create_splitter` (`eventId`) and `link_splitter_to_event` store `requestedEventId` instead. The API shows it as `linkedEvent`. The first "Split costs" click turns it into `linkedEvent`, provided the splitter's admin takes part in that event, so knowing an event's id is not enough to take its splitter.

`deleteSplitter` (admin only) removes a splitter for good, with its members, device picks and audit log. It is refused while the splitter has any group or personal expense that is not deleted.

## Member

A name inside one splitter. Members don't need an account. There is no User collection: signed-in users are identified by their Clerk user id from the ecosystem's shared Clerk app, and their email, name and avatar are read from the shared `core.users` (DAN-93).

| Field               | Type                               | Notes                                                              |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------ |
| `splitterId`        | ObjectId → Splitter                |                                                                    |
| `displayName`       | string                             | As typed, in NFC with single spaces, up to 50 characters           |
| `normalizedName`    | string                             | Set automatically: lowercase, no accents, `đ` → `d`, single spaces |
| `role`              | `admin` \| `treasurer` \| `member` | See "Roles" below                                                  |
| `userId`            | string                             | Optional Clerk user id, set when a signed-in user links the member |
| `linkedAt`          | Date                               | When someone claimed the name with their account (DAN-47)          |
| `linkedOnDeviceId`  | string                             | The device they claimed it on (DAN-47)                             |
| `createdByDeviceId` | string                             | Device that created the name, so it can be offered there again     |
| `removedAt`         | Date \| null                       | Soft delete; history stays                                         |

Indexes: `splitterId + normalizedName` unique among active members (so "Đặng Phạm" and "dang pham" clash, but a removed member's name can be reused), `splitterId + role`, `userId`.

**Roles** (DAN-38). One admin, set at creation and never changed. The admin can make any member who is linked to an account (`userId` set) treasurer, and turn them back into a member, with `setMemberRole`; both are written to the AuditLog. Treasurer rights need sign-in so they follow the account to any device and survive a cleared browser. The table lives in `backend/src/permissions.ts` (`PERMISSIONS`, `roleOf`, `requirePermission`) and every new mutation checks it there:

| Action                                 | Member      | Treasurer | Admin |
| -------------------------------------- | ----------- | --------- | ----- |
| Add and edit own transactions (device) | ✓           | ✓         | ✓     |
| Edit or delete anyone's transactions   |             | ✓         | ✓     |
| Enter transactions on behalf of others |             | ✓         | ✓     |
| Manage fund contributions              |             | ✓         | ✓     |
| Mark settlement transfers as done      | payer/payee | ✓         | ✓     |
| Add/remove members, grant treasurer    |             |           | ✓     |

Name helpers live in `shared/src/names.ts` (DAN-32), so the frontend and backend agree: `cleanName` (what is stored), `normalizeName` (the key above, also used for search), `nameMatches` (search boxes: "dang" finds "Phạm Đăng") and `findSameName` (duplicate check before saving).

## Device

One browser or phone, identified by a random `deviceId` the client generates and keeps in local storage. Devices are global, not per splitter.

How the id is kept (DAN-30, [`backend/src/device.ts`](../backend/src/device.ts), [`frontend/src/lib/device.ts`](../frontend/src/lib/device.ts)):

- The browser creates a UUID on its first visit, stores it in `localStorage`, and sends it as the `X-Device-Id` header on every GraphQL request.
- On every page load it calls `registerDevice(deviceId, label)`. The server upserts the device and keeps the id in an httpOnly cookie (`bs_device`, path `/graphql`, 400 days). If the browser sends a brand-new id while the cookie names a known device, `localStorage` was cleared, so the server returns the old id and the browser keeps that. This matters on iPhones: Safari wipes `localStorage` after 7 days without a visit, but not server-set cookies.
- The label ("iPhone · Safari", "iPhone · Zalo", "Windows · Chrome") is built in the browser from the user agent and is for display only. The user can add a nickname ("Dang's phone"), asked when they first join a splitter on that device (DAN-41) and editable from the footer.
- A `deviceId` works like a password for that device's entries: the API returns it only for the caller's own device (`ThisDevice`), never for anyone else's. Other devices are shown by label and nickname only.
- Limits: private browsing, clearing the site's data (cookie included), or opening the link inside another app's browser (Zalo, Facebook) gives a new device. Entries from the old one become read-only there, unless the member is signed in to a linked account; a treasurer or the admin can still change them.

| Field                       | Type   | Notes                                       |
| --------------------------- | ------ | ------------------------------------------- |
| `deviceId`                  | string | Unique                                      |
| `label`                     | string | From the user agent, e.g. "iPhone · Safari" |
| `nickname`                  | string | Optional, set by the user                   |
| `agentUserId`               | string | Set only on an account's "AI agent" device  |
| `appUserId`, `appOrigin`    | string | Set only on an app device (see below)       |
| `firstSeenAt`, `lastSeenAt` | Date   |                                             |

**AI agent device (DAN-125).** An agent calling `/mcp` has no browser, so each account gets one server-side device labelled "AI agent" (`agentDeviceId` in [`backend/src/apiKeys.ts`](../backend/src/apiKeys.ts)), unique by `agentUserId`. Its `deviceId` is never sent to any client. Expenses the agent adds are bound to it like any device's: the agent can change them later, and so can the member in the app while signed in (see Edit rights).

**App devices (DAN-94).** Another ecosystem app calls with the user's session token and no device. What it adds is recorded on one server-side device per account and app (`callerDevice` in [`backend/src/device.ts`](../backend/src/device.ts)), unique by `appUserId + appOrigin` and labelled after the app, so an expense from a trip's shopping list shows as added on "Journei". Its `deviceId` stays on the server too.

## ApiKey

Personal keys (`bsk_...`) that let a bot or script use `/mcp` as the account that created them (DAN-125). Only the SHA-256 `hash` is stored, plus `userId` (Clerk id), `name`, `prefix` (first characters, to tell keys apart), `createdAt` and `lastUsedAt`.

## MemberDevice

A name picked on a device through the join link (DAN-41, [`backend/src/memberDevices.ts`](../backend/src/memberDevices.ts)). Members don't sign in, so this row is what lets a device open a splitter and which member it acts as there.

| Field         | Type                | Notes                                  |
| ------------- | ------------------- | -------------------------------------- |
| `splitterId`  | ObjectId → Splitter |                                        |
| `memberId`    | ObjectId → Member   | The name picked                        |
| `deviceId`    | string              | The device that picked it              |
| `firstUsedAt` | Date                |                                        |
| `lastUsedAt`  | Date                | The latest active pick is the "me" one |

Indexes: `splitterId + deviceId + memberId` (unique), `splitterId + deviceId + lastUsedAt`, `memberId`.

**Joining** (`joinSplitter(token, input)`): the invite page lists the active names (only while joining is on), the ones this device created, picked or added transactions as first. Picking an existing name is allowed even if it was used on another device (same person, new phone); picking one linked to a _different_ signed-in account is refused. A new name that matches an existing one ignoring case and accents is refused with `NAME_TAKEN` and the existing member's id, so the client can suggest it; new names cannot be added once the splitter is locked. A signed-in joiner can link the member to their account (`linkAccount`), and an account can be linked to only one member per splitter.

**Who can open a splitter** (`canRead`): the admin, a member linked to the signed-in account, or a device with a pick of an active member. `Splitter.me` is the linked member first, otherwise this device's latest pick. Roles still need sign-in (`roleOf`), so a device pick never gives treasurer rights.

## Transaction

One movement of money in a splitter.

| Field                     | Type                                   | Notes                                                                         |
| ------------------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| `splitterId`              | ObjectId → Splitter                    |                                                                               |
| `type`                    | see below                              |                                                                               |
| `amount`                  | integer, minor units                   | Greater than 0, in the settlement currency                                    |
| `original`                | `{ currency, amount, rate, rateDate }` | Only when paid in another currency; `rate` only while `amount` is an estimate |
| `description`, `category` | string                                 | Optional                                                                      |
| `date`                    | Date                                   | When it happened (defaults to now)                                            |
| `paidByMemberId`          | ObjectId → Member                      | Who handed over the money                                                     |
| `receivedByMemberId`      | ObjectId → Member                      | Who got the money                                                             |
| `paidFromFund`            | boolean                                | Expense paid from the initial fund                                            |
| `split`                   | `{ method, participants[] }`           | Who shares an expense or income                                               |
| `createdByMemberId`       | ObjectId → Member                      |                                                                               |
| `createdByDeviceId`       | string → Device                        | Edit rights are bound to this device (see below)                              |
| `requestId`               | string                                 | Optional, picked by the calling app (see below)                               |
| `deletedAt`               | Date \| null                           | Soft delete                                                                   |

Rules per type, enforced on validation:

| Type                | Payer                                  | Receiver                                | Split    |
| ------------------- | -------------------------------------- | --------------------------------------- | -------- |
| `expense`           | `paidByMemberId` **or** `paidFromFund` | none                                    | required |
| `income`            | none                                   | `receivedByMemberId`                    | required |
| `fund_contribution` | `paidByMemberId`                       | the fund                                | none     |
| `transfer`          | `paidByMemberId`                       | `receivedByMemberId` (different member) | none     |

**Split.** `method` is `equal`, `exact` or `shares`. Each participant stores `memberId`, the resolved `amount`, and `shares` for the `shares` method. Amounts are stored for every method so balances never redo the rounding; they must add up exactly to the transaction `amount`, and a member appears at most once. An `exact` split of an expense paid in another currency is typed in that currency: it is kept in `originalAmount`, and `amount` is worked out from it in proportion, again whenever the total changes.

The split is worked out by `splitAmount()` in [`shared/src/split.ts`](../shared/src/split.ts), which the expense form also runs for its live preview. `equal` and `shares` round down and hand the leftover minor units out one each, the payer first (when they share the cost), then in member order: 100.000 ₫ / 3 paid by the second member is 33.333 + 33.334 + 33.333. `exact` takes the typed amounts, which must add up to the total.

**Adding an expense (DAN-43).** `addExpense` needs the caller to be a member (today: the member linked to their account; DAN-41 adds names picked on a device) and a registered device, which is saved as `createdByDeviceId`. The payer defaults to the caller; another payer needs `actForOthers`, and `paidFromFund` needs `manageFund` and a splitter with an initial fund. Category is one of `EXPENSE_CATEGORIES` in [`shared/src/categories.ts`](../shared/src/categories.ts) (food, transport, lodging, activities, shopping, other); `note` is optional free text. Each one is written to the AuditLog. An app that may have to repeat a call sends a `requestId`: the same one again returns the expense it made (while it is not deleted) instead of adding another. `addPersonalExpense` takes one too.

Indexes: `splitterId + deletedAt + date` (the transaction list), `splitterId + createdByMemberId` ("my transactions"), `createdByDeviceId`, `splitterId + createdByMemberId + requestId` (unique, not deleted).

**Edit rights (DAN-47).** `editRight` in [`backend/src/graphql/transactions.ts`](../backend/src/graphql/transactions.ts) decides who may change or delete a transaction, for `updateExpense`, `deleteExpense`, `restoreExpense` and the MCP tools alike. On a locked splitter nobody may. Otherwise:

- The admin and treasurers may change any transaction.
- The member who added it may, from the device in `createdByDeviceId`.
- That member may also do so from any device while signed in to the account their name is linked to. An AI agent acts as that account, so it counts too.
- Exception: anyone with the join link can claim a name nobody has linked yet. So when a name was claimed (`Member.linkedAt`), entries made earlier stay bound to their device, unless that is the device the name was claimed on (`linkedOnDeviceId`). Otherwise signing in and claiming someone's name would be a way around the device rule. Names the admin or an event linked up front, and links from before DAN-47, have no `linkedAt` and no such limit.

`Transaction.canEdit` and `editBlock` (`locked`, `other_person`, `other_device`) tell the client; when blocked, the app shows who can change it and on which device it was added (`addedOn`: label and nickname, never the id) instead of the form.

**Deleting.** `deleteExpense` sets `deletedAt` and `restoreExpense` clears it (the "Undo" after deleting), unless someone in the expense has been removed since. A restore is logged as `create`.

## PersonalExpense

Something a member bought just for themselves on a trip (DAN-135). It is a collection of its own rather than a kind of `Transaction`, so code that reads the group's transactions, balances, settlement or AuditLog can never include it.

| Field                             | Type                 | Notes                                                               |
| --------------------------------- | -------------------- | ------------------------------------------------------------------- |
| `splitterId`                      | ObjectId → Splitter  |                                                                     |
| `memberId`                        | ObjectId → Member    | The name it was added under                                         |
| `userId`                          | string \| null       | The owner's Clerk user id; null when added without a linked account |
| `createdByDeviceId`               | string → Device      |                                                                     |
| `amount`                          | integer, minor units | Greater than 0, in the settlement currency                          |
| `original`                        | as on a transaction  | Only when paid in another currency                                  |
| `description`, `category`, `note` | string               | Same rules as an expense                                            |
| `date`                            | Date                 |                                                                     |
| `requestId`                       | string               | As on a transaction                                                 |
| `deletedAt`                       | Date \| null         | Soft delete, for Undo                                               |

Indexes: `splitterId + userId + date`, `splitterId + memberId + createdByDeviceId`, `splitterId + memberId + requestId` (unique, not deleted).

**Who can see it.** Only the person who added it; roles give no access. Anyone with the join link can pick any name, so the name alone is not proof. Every read and write goes through `ownScope` in [`backend/src/graphql/personalExpenses.ts`](../backend/src/graphql/personalExpenses.ts):

- Signed in to the account the name is linked to: everything that belongs to the account, on any device, AI agent included.
- Otherwise: only what was added on this device, under the name it uses now, without an account.
- When the linked account opens the splitter on a device, what that device added under the same name while signed out moves to the account. Entries from other devices do not, since someone else may have added them.

Anyone else's id answers `NOT_FOUND`, as if it did not exist. Changes are not written to the AuditLog, which is the group's history. Personal expenses stay editable on a locked splitter. Removing a member does not check them (that would tell the admin they exist).

**What the trip cost me.** `Splitter.mySpending` adds the caller's personal expenses to their part of the group's expenses, in total and by category. Computed on every read, like balances.

## Balances and settlement

Computed on every read from the live transactions, never stored.

**Balances (DAN-51).** `computeBalances()` in [`shared/src/balances.ts`](../shared/src/balances.ts) gives each member, positive meaning they should receive:

```
+ expenses paid out of pocket   − share of all expenses (fund-paid ones too)
− income received and held      + share of income
+ fund contributions paid in    − fund money held as its holder (collected − spent from the fund)
+ settlement transfers sent     − settlement transfers received
```

Until the fund has a holder (milestone 5), fund money stands alone as `fund`, signed like a balance. Member balances plus `fund` always sum to exactly 0; the function throws otherwise.

**Settlement (DAN-52).** `settle()` in [`shared/src/settlement.ts`](../shared/src/settlement.ts) turns the balances into transfers. Members at 0 drop out. Up to 20 people with a non-zero balance, a bitmask search over subsets finds the most disjoint groups whose balances sum to 0; a group of k settles with k − 1 transfers, so this is the true minimum. Larger groups fall back to greedy (largest debtor pays largest creditor, at most n − 1 transfers). Input is sorted by id first, so the same balances always give the same transfers. Options: `roundTo` rounds each balance to the nearest step (1.000 ₫ for VND, one whole unit otherwise) and gives the leftover to one person (the hub, or whoever has the largest balance), so every transfer is round and `rounding` lists who gained or lost what; `viaMemberId` routes every payment through one member, usually the treasurer. An unheld fund takes part as a party of its own (a null member in the API).

## AuditLog

Append-only history of changes to transactions and members. Entries are never updated or deleted.

| Field             | Type                             | Notes                                                                 |
| ----------------- | -------------------------------- | --------------------------------------------------------------------- |
| `splitterId`      | ObjectId → Splitter              |                                                                       |
| `entity`          | `transaction` \| `member`        | Default `transaction` (entries from before DAN-37 have none)          |
| `transactionId`   | ObjectId → Transaction           | Required when `entity` is `transaction`                               |
| `targetMemberId`  | ObjectId → Member                | Required when `entity` is `member`: who was added, renamed or removed |
| `action`          | `create` \| `update` \| `delete` |                                                                       |
| `memberId`        | ObjectId → Member                | Who made the change                                                   |
| `deviceId`        | string → Device                  | Where it was made from; required for transactions                     |
| `before`, `after` | object \| null                   | Snapshots; `before` is null on create, `after` on delete              |
| `createdAt`       | Date                             |                                                                       |

Indexes: `transactionId + createdAt`, `targetMemberId + createdAt`, `splitterId + createdAt`.

**Member changes (DAN-37).** Only the admin adds, renames and removes members (`addMember`, `renameMember`, `removeMember`), and not on a locked splitter. Names follow the same rule as the unique index, so "dang" cannot be added next to "Đăng", while renaming "Dang" to "Đăng" is allowed. Removing is a soft delete (`removedAt`): the name leaves the member list and the join screen, and can be added again later. A member who pays, receives, shares or added a transaction that is not deleted cannot be removed (error code `MEMBER_IN_USE`), because that would change everyone's balance; reassigning their transactions may come later. The admin cannot be removed. Member snapshots hold `displayName`, `role` and `userId`.
