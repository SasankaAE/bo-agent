# Decisions

## 2026-12-09 — Day 1 schema was authored here

`0001_init_schema_rls.sql` was not in the workspace when this build started. The dev Supabase project (`boagent-dev`) had a partial organization migration whose tables were already gone, while a signup trigger still called a missing `profiles` table. Migration `0001` drops that trigger and installs the tenant model this day requires.

## Active workspace lives in an httpOnly cookie

`bo_tenant_id` is the active tenant. It is not stored on `profiles`, so one account can belong to more than one workspace. `getTenantContext()` reads the cookie and checks `memberships` with the user-scoped Supabase client. A missing or foreign tenant id throws `NO_TENANT`.

## Two actions cannot call getTenantContext() first

`createWorkspace` and `acceptInvite` run before the user is a member, so `getTenantContext()` would always throw. They call `requireUser()` and then the `create_tenant` or `accept_invite` RPC. `switchWorkspace` also calls `requireUser()` and checks the membership before setting the cookie. The auth callback only exchanges a session code. Every other tenant mutation calls `getTenantContext()` first.

The service role key is not read anywhere under `apps/web`. RLS tests use it only to create confirmed users, seed `usage_events`, and delete fixtures.

## Invites are stored, not emailed

Day 1 does not send mail. An owner or admin inserts a pending row. The inviter shares `/invite/{id}`. Accepting requires a signed-in profile whose email matches the invite. Roles on an invite are admin, member, or viewer. Owner is not invitable. A workspace must keep one owner.

## Viewer and billing tables

`categories` is the tenant-scoped table used to prove read and write policies before budget features exist. `audit_log` is append-only for `authenticated`: select is allowed for members, and insert, update, and delete are revoked. Category changes write audit rows from a security-definer trigger. `usage_events` and `subscriptions` are select-only for members. `create_tenant` inserts the free subscription itself.

## Anonymous access

`anon` has no table privileges on tenant data. Policies are not granted to `anon`. A failed privilege check is the intended "anon gets nothing" result.

## Workspace deletion

The last-owner guard does not run when Postgres is already cascading a delete from `tenants`. A direct delete of the sole owner still fails. Category audit rows are not written during that cascade.

## 2026-12-10 — Product tables were not in 0001

Day 1 `categories` stays as the small RLS fixture table. Budgets, budget lines, transactions, and category memory were added in `0005_budgets_transactions.sql`. Category on a transaction or budget line is free text, not a foreign key to `categories`, so an import does not have to create a category row first.

## 2026-12-11 — Agent layer

Migration numbers continue at `0006` and `0007`. The Day 3 prompt referred to `0003` and `0004`, which already exist for tenant deletion and audit skipping.

The installed AI SDK is v6. Structured model output uses `generateText` with `output.object`. Chat uses `streamText`, `stepCountIs(8)`, and `toUIMessageStreamResponse`. Interactive chat streams through xAI (`@ai-sdk/xai`) with default model `grok-4-7`, overridable via `XAI_CHAT_MODEL` and `XAI_API_KEY`. In-chat specialist `completeObject` calls and background jobs still use Anthropic (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`). Embeddings use OpenAI `text-embedding-3-small` (1536 dimensions) because Anthropic has no embeddings endpoint. `generateObject` from older SDK docs is not used.

Agents never update budget lines. `propose_budget_change` inserts a pending `action_proposals` row whose before and after amounts are read from the database, and the database constraint keeps the two-line total unchanged. `record_agent_audit` writes `actor_type = 'agent'` for a signed-in member. Scheduled jobs use the service role only through `adminDb(tenantId)`, which rejects a missing tenant id and filters every query by that id. Listing active tenant ids for the Monday fan-out is the one unscoped read, and it returns ids only.

`recordUsage` logs token counts and the tenant id. Pricing is left for a later day. Category memory embeddings are `extensions.vector(1536)`. `match_category_memory` is security invoker and filters on `tenant_id`, so RLS still applies.

## 2026-12-12 — Approvals, quotas, and Dodo Payments

Day 4 asked for migrations `0005` and `0006`. Those numbers were already used, so approvals are `0008`, usage is `0009`, and billing is `0010`. Day 1 subscriptions had no Stripe columns, so `dodo_customer_id` and `dodo_subscription_id` are new columns.

Approving a proposal calls `apply_proposal`, which is security invoker. It re-reads the budget lines and refuses when they no longer match the proposal. A second approval sees status `applied` and does not move money again. A trigger blocks setting `applied` or `expired` unless the function set a transaction-local flag, so a direct update cannot skip the check. Rejected and expired proposals are not applied. Pending proposals older than 14 days are expired by a daily Inngest job, one tenant at a time.

`usage_events` still cannot be inserted by `authenticated`. `recordUsage` writes through `insertUsageEvent` in `admin-db.ts`, which requires a tenant id. Quota reads on a user request use that user's Supabase client. Background jobs use the same helper with the service role. Rate limiting fails open when Upstash is missing or errors, and is logged. Quota lookup errors fail closed for model calls. The free and pro numbers live in `packages/shared/src/plans.ts`.

Dodo is the merchant of record. Checkout is created with the Node SDK, and `metadata.tenant_id` comes from `getTenantContext()`, not the browser. The webhook route uses `Webhooks` from `@dodopayments/nextjs`, which verifies the signature and returns 401 when it fails. The webhook id is claimed in `processed_webhooks` before the subscription row changes. Active and renewed events set Pro. Cancelled stays Pro until `current_period_end`. On hold, failed, and past due keep Pro for a 3-day `grace_until`, then a daily job sets the plan back to free. The customer portal route loads `dodo_customer_id` for the signed-in tenant. It does not accept a customer id from the query string. Plan changes write `audit_log` with `actor_type = 'system'`.

A proposal cannot move more than half of the source category, and it cannot target a locked category. Untrusted text is length-capped and stripped of control characters. Instruction-like text is logged as a count, not rewritten. Saved assistant text is scanned for key-shaped strings and for claims that a budget was changed.

## Budget currency

A budget currency is any three letters, uppercased on save. There is no allowlist and no numeric range. `USD` is only the default when the field is left blank. The name is 1–80 characters, and the end date must be a real date on or after the start.

## Money and percents

Stored `amount_cents` is signed: negative is spend, positive is income or a refund. Variance “actual” is net spend, the negation of the sum. Percents are integers, rounded half up with integer arithmetic. `near` means at least 90% used and not already over. `toCents` rejects zero and more than two decimal places. Budget lines may be zero cents; the editor treats `0` and `0.00` as zero before calling `toCents`.

## Reallocation and forecast

`suggestReallocation` runs only after 70% of the period has elapsed. It pulls from unlocked categories under 60% used, down to `max(minimumCents, actual spend)`, and gives that amount to unlocked over-budget categories. The total of budgeted amounts does not change. `forecastMonthEnd` is a run-rate from the caller-supplied `today`. A day before the period starts forecasts zero. Finance functions do not read the clock.

## Import dedupe and audit

The unique key is `(tenant_id, dedupe_hash)`. The hash is SHA-256 of `occurred_on|normalized description|amount_cents|currency`, recomputed on the server. The importer selects existing hashes in batches of 500 and inserts the rest. A unique-violation race is counted as a duplicate. That is the same outcome as `on conflict do nothing` without relying on an upsert that would rewrite an existing row. One `record_audit` row stores inserted, duplicate, and error counts only.

`record_audit` is the only insert path for `audit_log`. Authenticated users can select it. The function checks owner, admin, or member, then writes through a security-definer helper.

## Category memory

`category_memory.embedding` is `jsonb` and stays null until a later day adds vectors. Changing a category sets `category_source` to `user` and upserts memory on `(tenant_id, description)` using the lowercased description. Uncategorized transactions are omitted from variance and spend charts.

## Dashboard clock

The dashboard passes the server’s current UTC date into the pure finance functions. Budget and date range live in the URL. Charts receive already computed numbers. Display values divide cents by 100 only inside the chart component.

## Seed and browser smoke

`pnpm seed` exits unless `ALLOW_DEMO_SEED=true`, and it also exits when `SEED_ENV` or `VERCEL_ENV` is `production`. It uses the service role only to confirm the demo user, then writes the budget and transactions with that user’s session so RLS applies. The Playwright smoke test is not part of CI. It skips unless `E2E_EMAIL` and `E2E_PASSWORD` are set.

## 2026-12-13 — Proposal approval failed with a status check

Approving proposal `703e6927-6831-4639-8356-d7aa35abc1f6` on dev (`umqxzvvkziipswicjpvq`) did not create a budget. The row was `kind = create_budget`, `status = pending`, and `after.lines[0].amount` was integer cents (`220822`) against `budget_lines.amount_cents bigint` — not a decimal money column.

A rolled-back `UPDATE … SET status = 'applied'` failed with Postgres `23514` / `action_proposals_status`. The live check only allowed `pending`, `approved`, and `rejected`. Migration `0008_approvals`, which adds `applied` and `expired`, is not in the applied migration list. `apply_create_budget` is `SECURITY DEFINER` with `EXECUTE` for `authenticated` (migrations `0013` and `0014`). There is no `action_proposals` UPDATE policy until `0015`, which also widens the status check. Earlier `not_found` and `permission denied for table action_proposals` came from `SECURITY INVOKER` plus `SELECT … FOR UPDATE` under RLS before those grants.

The Server Action mapped unknown database errors to “The proposal could not be updated.” It now logs the Postgres message (proposal id and tenant id only) and sets the new budget cookie after a successful create.

## 2026-12-13 — Conversational budget builder

The revised Day 3 flow interviews the person, drafts a `BudgetPlan`, and writes a budget only after approval. Migration numbers continue at `0011`. `0006` already created `agent_runs`, `agent_messages`, and reallocation-shaped `action_proposals`, so this migration adds `intake_profiles`, `chat_threads`, and the `create_budget` / `update_budget_plan` kinds instead of replacing those tables.

`agent_messages.content` stays text. Structured UI parts are stored in a new `parts` jsonb column. Reallocation rows keep their amount columns and `kind = 'reallocate'`. A create-budget row stores the plan in `after` and leaves the reallocation columns null. `apply_create_budget` is security invoker: it re-checks that the proposal is pending and the caller is an owner or admin, inserts the budget and lines, then marks the proposal applied. A second call returns the existing budget id. `apply_proposal` still moves money for reallocations.

Every plan amount is produced by `buildBudgetPlan` in `packages/shared`. The planner model may rewrite rationales only. If fixed costs exceed income, the draft tool returns that error and does not show a plan. `ask_user` has no server `execute`; the chat form returns the tool result. Viewers do not get intake, draft, review, categorize, or proposal tools.

Background jobs still reach the database only through `adminDb(tenantId)`. The Monday analysis, categorize batch, and embedding backfill functions already use that helper. `CATEGORIZER_MODEL` overrides the model for categorization only. `ANTHROPIC_MODEL` remains the supervisor default (`claude-sonnet-5-5`).

`update_budget_plan` is reserved in the check constraint. Small edits of an existing budget still go through `propose_budget_change` or the direct line editor, which writes `audit_log` and is not an agent action.

## Leaked-password protection

After the migration, the Supabase security advisor reported no critical findings. It reported one warning: leaked-password protection is disabled. That is an Auth setting in the project dashboard (HaveIBeenPwned), not a schema change, so it is left for the project owner to enable.

## 2026-12-13 — Chat-first shell

The signed-in app opens on chat at `/app`. A new thread gets a client-generated id and moves to `/app/chat/[threadId]` after the first user message so refreshes keep history. Finance pages (`/app/budgets`, transactions, import, proposals, billing, usage) stay as routes but render inside the same sidebar shell with **Back to chat**, not a top nav.

The layout is a persistent three-pane frame on large screens: sidebar (threads and workspace links), centered chat (max width ~48rem), and a collapsible **live budget** panel. The panel reads `loadBudgetPanelSnapshot` on the server and uses the budget period for charts—no manual From/To filters on the home screen. Active budget is stored in the `bo_budget_id` httpOnly cookie via `setActiveBudget`. After proposal approval, `revalidatePath("/app", "layout")` refreshes the panel without remounting chat.

On small screens the sidebar is a drawer and the budget panel is a bottom sheet toggled from the header. Structured tool results (plans, KPI-style tables, transactions, proposals) render as inline cards in `components/chat/*`; the model never prints a dashboard as prose.

### UI pass (shadcn)

The shell uses shadcn `SidebarProvider`, `Sheet` (mobile nav), `Drawer` (phone budget panel), and `ResizablePanelGroup` on `react-resizable-panels@2.x` (v4 expects a React `Activity` export not present on our React 19.2 build). Charts use shadcn `Chart` + theme tokens `--chart-1`…`5`. Theme is class-based via `next-themes` (lime primary preserved). Sonner replaces the custom toast list.

### MCP verification notes

- **Supabase (`boagent-dev`, ref `umqxzvvkziipswicjpvq`)**: UI code matches migration `0011_conversational_budget.sql`. If `chat_threads` is missing on the remote project, thread list and chat persistence fail until that migration is applied with `apply_migration` (same SQL as in-repo).
- **Vercel**: Preview build status should be checked after push; runtime log review for `/api/chat` is only needed when debugging stream failures.

## 2026-12-15 — LangGraph orchestration behind AGENT_ENGINE

Installed versions, read from the lockfile after `pnpm add` (not from memory):

| Package | Version |
| --- | --- |
| `@langchain/langgraph` | 1.8.1 |
| `@langchain/langgraph-checkpoint-postgres` | 1.2.0 |
| `@langchain/core` | 1.5.5 |
| `pg` | 8.23.1 |
| `ai` | 6.x (already in the app) |

`StateGraph` still takes `Annotation.Root`. A node name cannot also be a state key, so the classifier writes `intent` instead of `route`. `interrupt(value, { responseSchema })` parses the resume value and throws `ZodError` when it does not match. Resume is `new Command({ resume })` on the same `thread_id`. `isInterrupted` reads the `__interrupt__` channel. `PostgresSaver.fromConnString` builds a pool with the driver default of 10 connections. This app constructs `new PostgresSaver(new Pool({ max: 4 }), undefined, { schema: "langgraph" })` so a serverless burst cannot open more than four connections. The driver is node-postgres, so `LANGGRAPH_DATABASE_URL` must be the direct or session connection, not the transaction pooler (port 6543).

`setup()` is not called from the request path. Migration `0017_langgraph_checkpoints.sql` creates the `langgraph` schema and the four tables from that package's migration list (versions 0 through 5), then revokes `anon` and `authenticated` and enables forced RLS with no policies. A later `setup()` sees version 5 and does nothing. `scripts/langgraph-setup.ts` is the same sequence for an operator who applies it with the direct URL. The schema is not added to the Data API exposed schemas.

`@ai-sdk/langchain` was not added. Its `toUIMessageStream` turns LangChain messages into UI parts. Our pauses are `interrupt()` payloads, not tool calls, and the chat UI already renders `tool-ask_user` and `propose_budget_plan`. `/api/chat` writes those parts itself when `AGENT_ENGINE=langgraph`. `@langchain/anthropic` was not added either. The planner and reviewer still go through `completeObject`, which already sets Anthropic `cacheControl: ephemeral`. The legacy interactive stream stays on xAI. The graph router is keyword-based and does not call a model. `GRAPH_ROUTE_MODEL` is reserved if a classifier is added later.

After applying `0017` on `boagent-dev`, `anon` and `authenticated` have no grants on the four `langgraph` tables, and each has forced row level security with no policies. The security advisor reports that as info ([RLS enabled, no policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy)). That is the lockout: the Data API roles cannot read checkpoints. The direct Postgres role used by `PostgresSaver` bypasses RLS, which is why the thread id is checked in application code first. The same advisor still warns that `apply_create_budget`, `apply_proposal`, and `reject_proposal` are security definer and callable by signed-in users. That is intentional: those functions check `auth.uid()` and role themselves. Leaked-password protection is still disabled in Auth.

The default remains `AGENT_ENGINE=legacy`. The LangGraph modules are unused until that variable is `langgraph` and `LANGGRAPH_DATABASE_URL` is set. Checkpoints then survive a new serverless instance because the thread id is `${tenantId}:${chatThreadId}` in Postgres. The id is built on the server after `assertThreadAccess` on the user-scoped `chat_threads` row. Role, user id, and the database client are rebuilt on every request in `config.configurable` and are not checkpointed.

Approval from the plan card still goes through `decideProposal`. When the engine is LangGraph and the proposal has a `thread_id`, that action resumes the graph after the existing RPC. A member is rejected by `resumeAllowed` before `Command`, so the pause is not consumed. A second resume of a finished pause returns "That step was already answered." Agents still cannot write a budget. `apply` calls `apply_create_budget`. Proposals use an idempotency key of thread id plus plan hash, and a revision stores `supersedes_id`.
