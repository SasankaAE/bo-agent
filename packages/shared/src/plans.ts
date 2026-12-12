export const plans = {
  free: { monthlyTokens: 100_000, monthlyRuns: 50, chatRpm: 10, importRows: 5_000, members: 2 },
  pro: { monthlyTokens: 3_000_000, monthlyRuns: 1_500, chatRpm: 40, importRows: 20_000, members: 15 },
} as const;

export type PlanName = keyof typeof plans;
export type PlanLimits = (typeof plans)[PlanName];

export function isPlanName(value: string): value is PlanName {
  return value === "free" || value === "pro";
}

export type UsageTotals = {
  tokens: number;
  runs: number;
};

export type QuotaDecision = {
  allowed: boolean;
  remaining: number;
  reason: string;
};

export function evaluateQuota(plan: PlanName, usage: UsageTotals): QuotaDecision {
  const limits = plans[plan];
  const tokenRemaining = limits.monthlyTokens - usage.tokens;
  const runRemaining = limits.monthlyRuns - usage.runs;
  if (tokenRemaining <= 0) {
    return { allowed: false, remaining: 0, reason: "Monthly token quota is used up." };
  }
  if (runRemaining <= 0) {
    return { allowed: false, remaining: 0, reason: "Monthly run quota is used up." };
  }
  return { allowed: true, remaining: Math.min(tokenRemaining, runRemaining), reason: "" };
}

export type SubscriptionClock = {
  plan: string;
  status: string;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
};

const graceStatuses = new Set(["on_hold", "failed", "past_due"]);

export function effectivePlan(row: SubscriptionClock, now: Date): PlanName {
  if (row.plan !== "pro") return "free";
  if (row.status === "expired") return "free";
  if (row.status === "canceled" && row.currentPeriodEnd && Date.parse(row.currentPeriodEnd) <= now.getTime()) {
    return "free";
  }
  if (graceStatuses.has(row.status) && row.graceUntil && Date.parse(row.graceUntil) <= now.getTime()) {
    return "free";
  }
  return "pro";
}

export class LimitError extends Error {
  readonly code: "QUOTA_EXCEEDED" | "RATE_LIMITED";
  readonly resetAt: string;

  constructor(code: "QUOTA_EXCEEDED" | "RATE_LIMITED", message: string, resetAt: string) {
    super(message);
    this.name = "LimitError";
    this.code = code;
    this.resetAt = resetAt;
  }
}
