# Bug log

## Proposal approval returned a generic failure

- Symptom: Approve on a pending create-budget plan showed "The proposal could not be updated" or "That proposal was not found." Proposal `703e6927-6831-4639-8356-d7aa35abc1f6` stayed pending.
- Root cause: Dev database never applied migration `0008`. `action_proposals.status` rejected `applied` (`23514`). `decided_by` and `decided_at` were missing (`42703`). Earlier, `apply_create_budget` was `SECURITY INVOKER`, so `SELECT … FOR UPDATE` under RLS raised `not_found`, and `authenticated` lacked `UPDATE`.
- Fix: Migrations `0013` through `0016` grant update, run approval RPCs as `SECURITY DEFINER` after an auth check, allow `applied` and `expired`, and add the decision columns. The server action logs the database message with proposal id and tenant id only.
- Test: Unit tests cover plan validation and proposal decisions in `packages/shared`. A live SQL regression that applies and rolls back a proposal still needs a user JWT; the failing statements were captured in Postgres logs during diagnosis.

## Intake label and amount looked swapped

- Symptom: Saved income label was `"10000"` and the amount was `50000` cents weekly.
- Root cause: The model composed the intake object. The question copy also said "in cents."
- Fix: Numeric-only income labels are rejected. The income question asks for the amount as money. Completeness requires fixed costs or an explicit empty list, a savings answer or a goal, and confirmation before draft.
- Test: `packages/shared/src/budget-plan.test.ts` completeness cases and `packages/agents/src/tools/plan-tools.test.ts`.
