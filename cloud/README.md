# SketchSpark cloud deployment

[Local setup](../README.md) | [Editor guide](../docs/editor.md) | [Node hosting](../docs/node.md)

Vercel serves the Vite build. The browser signs in through Supabase Auth and sends its access token directly to the Cloudflare Worker. The Worker verifies the issuer, audience, signature, expiry and authenticated role. A Durable Object coordinates each room using the existing streaming POST protocol. D1 holds room snapshots, revisions, comments, invitations and quota counts. Cursor movements and temporary drag previews stay in memory.

**Personal boards** · Sign in on each original device once to copy its account-specific boards to D1. The browser keeps its IndexedDB copies and version history. New devices download current drawings, titles, stars and Trash on sign-in. Templates, history and recovery drafts remain device-specific.

**Guest boards** · After signing in, choose **My boards → Review offline boards** to copy selected drawings from this browser. Guest originals and their history stay local. Trash is excluded. An exact name and drawing match is skipped, and a different drawing with the same title gets an “(offline)” suffix. The browser remembers each transfer separately for each account. Later guest edits stay separate. Use JSON export and import to transfer another version.

Wait for **Saved to cloud** before switching devices. Click the dashboard sync status to refresh. Reconnecting retries pending changes. If two devices edit the same board independently, the stale edit becomes a recovered board. Use a shared room for simultaneous editing.

**Shared rooms** · An authenticated account still needs an invitation. The owner URL grants owner permissions to its holder. Keep it private. Removing an account does not revoke a previously copied link. Rotate that link as well. Signed tokens can remain valid until their expiry.

Migration 0003 adds an account-scoped shortcut table. Creating a room or opening a valid invitation saves its link in D1. Existing room contents and URLs stay unchanged. Sign in on each original browser once to migrate old shortcuts. Earlier servers did not record which account opened a link, so rooms without a saved shortcut require reopening a valid link. The dashboard checks permissions on each refresh. Deleting a room removes all its shortcuts. Removing a shortcut affects only the signed-in account.

## Rehearse before publishing

Use Node.js 24 and npm. Run these from the repository root.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:cloud
```

The cloud test bundles the Worker without publishing and runs it in the local Cloudflare simulator with disposable D1 storage and a generated signing key. It makes no requests to a real Supabase project or Gemini. Running `npm run dev` without the three public variables continues to use the original local Node APIs and SQLite.

## Configuration boundaries

| Location | Contents | Git |
| --- | --- | --- |
| `cloud/wrangler.jsonc` and `cloud/migrations/` | Local defaults, placeholder IDs and schema changes | Commit |
| `cloud/wrangler.production.jsonc` | Deployment origins and real database binding | Ignore |
| `cloud/.dev.vars` and `.env.local` | Local Worker settings and Vite configuration | Ignore |
| Worker secrets | Gemini key for the deployed API | Store with Wrangler |

## 1. Supabase Auth

Apply the [signup consent migration](../supabase/migrations/20261228121600_signup_consent.sql) in the Supabase SQL Editor, separately from D1. Coordinate the frontend release with the migration. Once the trigger is active, all new Auth users, including manually created users, require the current signup declaration. Old clients must reload. Existing accounts are unchanged.

The authoritative record is in `public.signup_consents`. The database records one timestamp with time zone for both policies when the account is created, before email confirmation. Profile changes never update it. Deleting the Auth account deletes its receipt. When a policy changes, update `src/shared/policies.ts` and release a new migration replacing the trigger function with matching versions.

Create a separate staging project. Enable email and password sign-in, allow new signups and enable email confirmation. Use an asymmetric [JWT signing key](https://supabase.com/docs/guides/auth/signing-keys) with ES256 or RS256. The Worker uses the public keys from the project's JWKS endpoint. Legacy shared-secret tokens are unsupported.

In Authentication → URL Configuration, set the Site URL to the production frontend and allow its exact root URL including the trailing slash for confirmation and recovery links. Add the local or staging root only to the appropriate test project. Keep Supabase's confirmation URL in both email templates. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) before inviting users outside your Supabase team.

Check signup with a new mailbox, follow the confirmation link, then open My account from the dashboard avatar. Verify the email and edit the full name. Test Forgot password in a signed-out browser and follow the emailed link to set a new password. Confirm that the new password works. Never paste a reset URL into logs or issue reports.

Record the project origin and [publishable key](https://supabase.com/docs/guides/api/api-keys). Never put a service-role key, secret key, signing secret, Cloudflare token or Gemini key in the frontend.

## 2. Cloudflare

Choose a stable Vercel domain for the frontend first. Use separate staging and production databases, Workers and origins. Authenticate Wrangler and create the database once.

```sh
npx wrangler login
npx wrangler d1 create sketchspark
```

Copy [wrangler.jsonc](wrangler.jsonc) to the ignored file `cloud/wrangler.production.jsonc`. Set `database_id` to the returned ID and `database_name` to the actual database. Keep the binding names `DB` and `ROOMS`. Set `vars.APP_ORIGIN` to the exact Vercel HTTPS origin and `vars.SUPABASE_URL` to the exact Supabase project origin, with no trailing slashes. The browser origin check accepts one frontend. Use a separate staging Worker for preview URLs.

Verify the target account and database, then apply all [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) before deploying.

```sh
npx wrangler d1 migrations apply DB --remote --config cloud/wrangler.production.jsonc
npx wrangler deploy --config cloud/wrangler.production.jsonc
```

Record the returned Worker origin. For optional AI, run `npx wrangler secret put GEMINI_API_KEY --config cloud/wrangler.production.jsonc`. Set quotas in Worker variables and review provider spending controls before inviting users. The live POST stream keeps a room active. Test actual Worker requests and Durable Object duration against your plan.

### Local Worker and frontend

Set `SUPABASE_URL` in `cloud/.dev.vars`, apply migrations with `npx wrangler d1 migrations apply DB --local --config cloud/wrangler.jsonc` and run `npm run cloud:dev`. In a second terminal use `npm run dev` with the three frontend variables in `.env.local`, using `http://127.0.0.1:8787` as the API origin. Open `http://127.0.0.1:8080`.

## 3. Vercel

Import the repository root as a [Vite project](https://vercel.com/docs/frameworks/frontend/vite) using Node 24. [vercel.json](../vercel.json) selects `npm run build:cloud` and `dist`. Set these build variables before deployment.

| Variable | Example |
| --- | --- |
| `SKETCH_PUBLIC_API_ORIGIN` | `https://sketchspark-api.example.workers.dev` |
| `SKETCH_PUBLIC_SUPABASE_URL` | `https://your-project.supabase.co` |
| `SKETCH_PUBLIC_SUPABASE_KEY` | The project's `sb_publishable_…` key |

Setting any one of these variables enables cloud mode. Set all three together. Run `npm run build:cloud` with the HTTPS values to validate the frontend before deployment. Redeploy when these values change. Check sign-in, sharing, simultaneous editing, reviewer permissions, logout, revocation and reconnect with separate browser profiles. Confirm a room survives Worker replacement. Review actual usage before opening access.

## Existing data and rollback

Apply the D1 migrations before deploying the Worker and frontend. Migration 0002 adds personal tables without changing shared rooms. Existing browser data is uploaded by the signed-in client on the original origin. Export personal boards as JSON before changing browser origins. To preserve old SQLite room links, plan a separate private migration of the rooms and invitations with their original IDs, roles and tokens.

Back up D1 before schema changes. Keep the last compatible Worker and frontend releases. Roll those versions back together if collaboration fails, preserving the newest committed data. Avoid replacing live data with an older snapshot without reconciling edits and revoked invitations.
