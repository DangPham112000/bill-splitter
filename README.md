# Bill Splitter

Split the costs of a trip, project or party. Members join through a link without signing in, record what they paid and received, and the app works out who pays whom with the fewest transfers. Balances are in VND. An expense can be entered in any currency, such as THB or CNY: the app shows an estimate in VND from the day's rate until someone enters the exact amount charged.

## Stack

pnpm monorepo, the same stack as Event Manager:

- `frontend/`: React 19, Vite, TypeScript, Tailwind CSS, Apollo Client
- `backend/`: Node.js, Express, Apollo Server (GraphQL), Mongoose
- `shared/`: TypeScript used by both, such as the money helpers that format and parse amounts (`1.250.000 ₫`, `50k`, `1.2tr`). It builds on `pnpm install` and rebuilds in watch mode under `pnpm dev`.
- MongoDB 7
- `nginx/`: serves the built frontend and proxies `/graphql` and `/health` to the backend
- Clerk for optional sign-in, using the ecosystem's shared Clerk app (see [Sign-in](#sign-in))

## Data model

Collections, fields and indexes are described in [docs/data-model.md](docs/data-model.md). A splitter's currency is only the one picked first for new expenses; balances are in VND. Amounts are stored as integers in the currency's minor unit.

## Run locally

Requirements: Node.js 22+, pnpm 10 (`corepack enable`), Docker.

### Hot reload (day-to-day development)

```sh
pnpm install
docker run -d --name bill-splitter-mongo -p 127.0.0.1:27017:27017 mongo:7
pnpm dev   # backend on :4000, frontend on :5173
```

Open http://localhost:5173. Vite proxies `/graphql` and `/health` to the backend.
The backend reads `backend/.env` if present; copy `backend/.env.example` to change the defaults. Without Clerk keys the app runs signed out, which is enough for everything except creating a splitter.

### Whole app in Docker

```sh
docker compose up --build
```

Open http://localhost:8083 (set `APP_PORT` to use another port). This is the same `docker-compose.yml` that runs in production, so it needs the shared MongoDB from [ecosystem-infra](https://github.com/DangPham112000/ecosystem-infra) running first (it creates the `ecosystem` network and the `bill-splitter` Mongo user), and `MONGO_PASSWORD` set to that user's password.

## Sign-in

Sign-in is optional and never a gate: members join a splitter through its link without an account. Only becoming an admin (creating a splitter) needs it.

- The app uses the ecosystem's shared [Clerk](https://clerk.com) application `yolo-ecosystem` (production instance on `dantepham.site`), so one session works across every `*.dantepham.site` app.
- The frontend wraps the app in `ClerkProvider` (`components/ClerkWithRouter.tsx`), shows a "Sign in" button (Clerk's modal) or the user menu; any step that needs a full page runs on the app's own `/sign-in` and `/sign-up` routes, never on the shared Account Portal (its fallback is the root domain, which has no site), and the Apollo client sends the session token as `Authorization: Bearer <token>` when signed in.
- The backend verifies the token with `@clerk/backend` (`backend/src/auth.ts`) and puts the Clerk user id in the GraphQL context as `clerkId` (null when signed out or the token is invalid, so the request carries on anonymously). `requireClerkId(context)` throws `UNAUTHENTICATED` for actions that need an account. `{ me { clerkId email name avatar } }` returns the signed-in user or null.
- **There is no User table.** The Clerk user id is the identity: `Splitter.adminUserId` is the creator's Clerk user id and `Member.userId` is set to the member's Clerk user id when a signed-in user links their member. Email, name and avatar are read from the ecosystem's shared `core.users` (`backend/src/coreUsers.ts`, read-only; only the core-users service in `ecosystem-infra` writes it), with the Clerk API as fallback when a new user's webhook has not arrived yet (DAN-93). Use `findUsers` to show a splitter's admin and linked members.
- `CLERK_AUTHORIZED_PARTIES` is only `https://bills.dantepham.site`, so session tokens issued to the other apps are refused.

## AI agents (MCP)

Agents add expenses the same way the forms do (DAN-125). `POST /mcp` is a stateless Streamable HTTP MCP server ([`backend/src/mcp/`](backend/src/mcp/)), proxied by the frontend nginx like `/graphql`.

- **Sign-in:** a Clerk OAuth access token (connectors in claude.ai, ChatGPT, Gemini; dynamic client registration is on in the shared Clerk app), or a personal API key `bsk_...` made on the `/agents` page, sent as `Authorization: Bearer` or `?key=`. A 401 points OAuth clients at `/.well-known/oauth-protected-resource/mcp`, which names Clerk's Frontend API, decoded from `CLERK_PUBLISHABLE_KEY`.
- **Tools:** `list_splitters`, `get_splitter`, `check_duplicate_expense` (read only), `create_splitter`, `link_splitter_to_event`, `add_member`, `add_expense`, `update_expense`, `get_my_spending`, `add_personal_expense`, `update_personal_expense`. They call the GraphQL resolvers with a context for the signed-in user, so permissions are checked in one place. Nothing is deleted.
- **Identity:** the agent acts as the account's own member and from the account's "AI agent" device (see [docs/data-model.md](docs/data-model.md#device)). Names picked anonymously on a phone stay with that phone.
- **Currencies:** `add_expense`, `update_expense` and the personal ones take `currency` (what was paid in) and `exactAmount` (what it really cost in the settlement currency, once known). Without `exactAmount` the cost is estimated and marked `estimated`.
- **Duplicate guard:** `add_expense` refuses with `{ created: false, reason, duplicates }` when an expense with the same amount within a day has a similar description or was added in the last 15 minutes; the agent retries with `allowDuplicate: true` once the user agrees.
- Try it locally: create a key on `/agents`, then `claude mcp add --transport http bill-splitter http://localhost:5173/mcp --header "Authorization: Bearer bsk_..."`.

## Join links and link previews

The admin shares `/join/<inviteToken>` by copying it, through the phone's share sheet (Zalo, Messenger) or as a QR code, and can make a new link or turn joining off (DAN-36).

Chat apps read a page without running JavaScript, so link previews come from the server: the frontend nginx serves `/join/<token>` with SSI on, and the `<!--# include virtual="/link-preview/join/$invite_token" -->` comment in `frontend/index.html` is replaced by Open Graph tags from the backend (`GET /link-preview/join/:token`, `backend/src/linkPreview.ts`). The splitter's name, dates and member count go into the preview only while joining is on; old or unknown tokens get a generic preview. That backend route is reachable only through nginx's internal subrequest, and if the backend is down the page still loads without preview tags. On every other path, and under `pnpm dev`, the comment is a plain HTML comment. The preview image is `frontend/public/og-image.png`, linked from `APP_URL` (default `https://bills.dantepham.site`).

## iPhone Home Screen app

Added to the Home Screen, the site opens full screen like an app (`frontend/public/manifest.json` and the tags in `frontend/index.html`). They are read when it is added, so an older icon has to be removed and added again.

- iOS gives that app its own storage. Since iOS 17.2 it copies Safari's cookies once, when the icon is added, so the `bs_device` cookie makes the app the same device as that Safari and edit rights carry over (`DeviceProvider` then reloads what was asked before the device was restored). On older versions, it is a separate device: a signed-out person pastes their invite link (`JoinByLink`).
- Links tapped in a chat always open in Safari, never in this app. Links from the app to other sites open in Safari (`openInSafari`, as in Event Manager).
- The manifest's `scope` tells iOS which pages belong to the app. Without it, opening a splitter showed Safari's bars. A link from another Home Screen app, such as Event Manager's "Open bill", still opens in that app's Safari view: iOS cannot open one Home Screen app from another.
- Pulling down on the splitter list or a splitter refreshes it, and loads a new version of the app if one was deployed (`PullToRefresh`, `refreshApp`). `lockPageBounce` keeps the page still when there is nothing to scroll. Both come from Event Manager (DAN-138).
- There is no reload button there, so the splitter list and page load new data when the person comes back to the app (`useRefreshOnReturn`). Forms do not.
- Anything fixed to the top or bottom of the screen must leave room with `env(safe-area-inset-*)`.

## Deployment

Pushing to `main` deploys to production at **https://bills.dantepham.site** (`.github/workflows/deploy.yml`): it builds the backend and frontend images, pushes them to GHCR, copies `docker-compose.yml` to `/opt/bill-splitter` on the shared VPS and runs `doppler run -- docker compose up -d`. MongoDB is the ecosystem's shared instance (`ecosystem-mongo`, DAN-90): the backend logs in as the `bill-splitter` user with `MONGO_PASSWORD` from Doppler `bill-splitter/prd` (a reference to `shared/prd`). Pull requests run lint, typecheck and build (`.github/workflows/ci.yml`).

```
Browser ─HTTPS─▶ Cloudflare (proxied, SSL "Flexible") ─HTTP─▶ host nginx :80
  └─ bills.dantepham.site ─▶ 127.0.0.1:8083 (frontend nginx) ─▶ backend:4000 ─▶ ecosystem-mongo (shared)
```

Only the frontend publishes a port, bound to `127.0.0.1`. The backend and MongoDB are reachable only on the stack's internal Docker network.

### Secrets

All secrets live in Doppler project `bill-splitter`, config `prd`, so their values can be read again when needed. GitHub keeps only `DOPPLER_TOKEN`.

| Variable                                  | Value                                 | Used by                                                      |
| ----------------------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| `CLERK_SECRET_KEY`                        | `${shared.prd.CLERK_SECRET_KEY}`      | Backend, through `doppler run` on the VPS                    |
| `CLERK_PUBLISHABLE_KEY`                   | `${shared.prd.CLERK_PUBLISHABLE_KEY}` | Frontend build: CI passes it as `VITE_CLERK_PUBLISHABLE_KEY` |
| `CLERK_AUTHORIZED_PARTIES`                | `https://bills.dantepham.site`        | Backend                                                      |
| `VPS_HOST`, `VPS_USERNAME`, `VPS_SSH_KEY` | `${shared.prd.VPS_HOST}` etc.         | Deploy job (SSH to the VPS); masked in the logs              |

There is no `VITE_` copy in Doppler, because Doppler does not allow a reference to a reference. After changing a secret, re-run the deploy workflow.

GitHub repository secret: `DOPPLER_TOKEN` only (read-only service token for `bill-splitter/prd`). GHCR pushes and the VPS pull use the job's own `GITHUB_TOKEN`, which expires when the job ends, so there is no personal access token.

### One-time server setup

1. `mkdir -p /opt/bill-splitter` as the deploy user.
2. Host nginx: `/etc/nginx/sites-available/bills.conf` with `server_name bills.dantepham.site;` and `proxy_pass http://127.0.0.1:8083;` (plus the usual `Host`, `X-Forwarded-For` and `X-Forwarded-Proto $http_x_forwarded_proto` headers), linked into `sites-enabled`, then `nginx -t && systemctl reload nginx`. Check first that port 8083 is free (`ss -ltn`).
3. Cloudflare: a proxied `A` record for `bills` pointing at the VPS.
4. Doppler: store a read-only service token for `bill-splitter/prd` for the deploy user, scoped to the app directory: `doppler configure set token --scope /opt/bill-splitter`.
5. Clerk: `bills` is already in the allowed subdomains of the shared app.

## Health check

`GET /health` returns `200` with `{"status":"ok","database":"connected"}`, or `503` with `"degraded"` while MongoDB is unreachable. The same data is available as the GraphQL query `{ health { status database time } }`.

## Scripts

| Command             | What it does                           |
| ------------------- | -------------------------------------- |
| `pnpm dev`          | Run backend and frontend in watch mode |
| `pnpm build`        | Build all packages                     |
| `pnpm lint`         | ESLint across the repo                 |
| `pnpm typecheck`    | TypeScript checks for all packages     |
| `pnpm format`       | Format with Prettier                   |
| `pnpm format:check` | Check formatting                       |
