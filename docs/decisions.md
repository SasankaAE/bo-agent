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

## Leaked-password protection

After the migration, the Supabase security advisor reported no critical findings. It reported one warning: leaked-password protection is disabled. That is an Auth setting in the project dashboard (HaveIBeenPwned), not a schema change, so it is left for the project owner to enable.
