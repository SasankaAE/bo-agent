export {
  budgetInputMessage,
  budgetInputSchema,
  budgetLineInputSchema,
  csvRowInputSchema,
  defaultCategories,
  importResultSchema,
  transactionInputSchema,
  actionFailure,
  actionMessage,
  type ActionError,
  type ActionErrorCode,
  type ActionResult,
  type BudgetInput,
  type ImportError,
  type BudgetLineInput,
  type CsvRowInput,
  type DefaultCategory,
  type ImportResult,
  type TransactionInput,
} from "./domain";
export {
  amountForRange,
  askUserAnswerSchema,
  askUserInputSchema,
  askUserQuestionSchema,
  askUserResultSchema,
  budgetPlanSchema,
  buildBudgetPlan,
  completeness,
  largestRemainder,
  diffPlan,
  intakeProfileSchema,
  mergeIntake,
  mulDivRound,
  planToProposal,
  validateAskUserResult,
  validateBudgetPlan,
  type AskUserInput,
  type AskUserResult,
  type BudgetPlan,
  type BudgetPlanLine,
  type Completeness,
  type IntakeProfile,
  type PlanCheck,
  type PlanDiff,
  type PlanProposal,
} from "./budget-plan";
export { errorsToCsv, normalizeCsvRecords, type CsvDateFormat, type CsvMapping, type NormalizedImportRow } from "./csv";
export { fromCents, sanitizeText, toCents } from "./money";
export { LimitError, effectivePlan, evaluateQuota, isPlanName, plans, type PlanLimits, type PlanName, type QuotaDecision, type SubscriptionClock, type UsageTotals } from "./plans";
export { decideProposal, type LineSnapshot, type ProposalDecision, type ProposalSnapshot, type ProposalStatus } from "./proposals";
export {
  computeVariance,
  dedupeHash,
  forecastMonthEnd,
  inclusiveDays,
  monthlyTrend,
  spendByCategory,
  suggestReallocation,
  type BudgetLineAmount,
  type CategoryVariance,
  type DateRange,
  type LedgerTransaction,
  type Reallocation,
  type ReallocationOptions,
  type TrendPoint,
  type VarianceStatus,
} from "./finance/index";

import { z } from "zod";

export const memberRoles = ["owner", "admin", "member", "viewer"] as const;
export const inviteRoles = ["admin", "member", "viewer"] as const;
export const categoryKinds = ["income", "expense"] as const;

export type MemberRole = (typeof memberRoles)[number];
export type InviteRole = (typeof inviteRoles)[number];

export const TENANT_COOKIE = "bo_tenant_id";

const emailSchema = z.string().trim().email().max(320);
const passwordSchema = z.string().min(8).max(72);

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(80),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72),
});

export const magicLinkSchema = z.object({
  email: emailSchema,
});

export const workspaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(inviteRoles),
});

export const tenantIdSchema = z.string().uuid();

export const nextPathSchema = z
  .string()
  .trim()
  .max(200)
  .refine(
    (value) =>
      value.startsWith("/") &&
      !value.startsWith("//") &&
      !value.includes("://") &&
      !value.includes("\\"),
    "Redirect must stay on this site",
  );

export function parseMemberRole(value: string): MemberRole | null {
  const match = memberRoles.find((role) => role === value);
  return match ?? null;
}

export function canInvite(role: MemberRole): boolean {
  return role === "owner" || role === "admin";
}

export function canWrite(role: MemberRole): boolean {
  return role !== "viewer";
}

export function safeNextPath(value: unknown): string {
  const parsed = nextPathSchema.safeParse(value);
  return parsed.success ? parsed.data : "/app";
}
