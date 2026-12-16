# Bo -GCDeep Agent

Multi-tenant budget optimization. Day 1 is auth, workspaces, invites, and row-level security.

## Apps and packages

- `apps/web` — Next.js 15 App Router
- `packages/db` — generated Supabase types
- `packages/shared` — Zod schemas and role helpers
- `packages/agents` — reserved for later agent code
- `supabase/migrations` — SQL migrations

## Setup

1. Copy `.env.example` to `apps/web/.env.local`.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Set `SUPABASE_SERVICE_ROLE_KEY` only for `pnpm test:rls`. The web app does not read it.
4. `pnpm install`
5. `pnpm dev`

Apply `supabase/migrations` to the dev project before signing up. The migrations are already applied to the current dev project.

## Scripts

- `pnpm dev`
- `pnpm build`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test` — unit tests
- `pnpm test:rls` — RLS and import isolation tests against the dev Supabase project
- `pnpm seed` — demo tenant. Requires `ALLOW_DEMO_SEED=true` and refuses `SEED_ENV=production`
- `pnpm e2e` — Playwright smoke test. Skips unless `E2E_EMAIL` and `E2E_PASSWORD` are set

## Vercel

Create the project with the repository root as the root directory is wrong for this app. Set the Vercel root directory to `apps/web`. Preview and Production need their own `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Do not set the service role key on Vercel.

## GitHub

CI runs lint, typecheck, and unit tests on every pull request. The RLS job needs the three Supabase secrets above.
