import { describe, expect, it } from "vitest";
import {
  amountForRange,
  buildBudgetPlan,
  completeness,
  largestRemainder,
  diffPlan,
  intakeProfileSchema,
  mergeIntake,
  planToProposal,
  validateAskUserResult,
  validateBudgetPlan,
  type IntakeProfile,
} from "./budget-plan";

function family(): IntakeProfile {
  return intakeProfileSchema.parse({
    currency: "USD",
    period: "monthly",
    incomeSources: [{ label: "Salary", amount: 500_000, frequency: "monthly" }],
    fixedExpenses: [
      { label: "Rent", amount: 200_000, frequency: "monthly", category: "Housing" },
      { label: "Groceries", amount: 40_000, frequency: "monthly", category: "Food" },
    ],
    debts: [{ label: "Card", balance: 80_000, minimumPayment: 5_000, frequency: "monthly" }],
    goals: [{ label: "Emergency fund", targetAmount: 100_000, targetDate: "2027-06-01", priority: "high" }],
    constraints: { lockedCategories: ["Housing"], minPerCategory: { Transport: 2_000 }, savingsTargetPct: 10 },
    intakeConfirmed: true,
    householdSize: 4,
    notes: "School fees in the fall",
  });
}

describe("completeness", () => {
  it("lists every missing field and accepts a finished profile", () => {
    expect(completeness({}).missing).toEqual(["currency", "period", "incomeSources", "fixedExpenses", "savings", "intakeConfirmed"]);
    expect(completeness(family())).toEqual({ complete: true, missing: [] });
  });

  it("requires both dates for a custom period and complete rows", () => {
    const custom = completeness({
      currency: "EUR",
      period: "custom",
      incomeSources: [{ label: "Gig" }],
      fixedExpenses: [{ label: "Rent", amount: 1 }],
    });
    expect(custom.complete).toBe(false);
    expect(custom.missing).toEqual(["periodStart", "periodEnd", "incomeSources", "fixedExpenses", "savings", "intakeConfirmed"]);
  });
});

describe("amountForRange", () => {
  it("keeps a monthly amount across a calendar month and a one-time amount once", () => {
    expect(amountForRange(500_000, "monthly", "2026-12-01", "2026-12-31")).toEqual({ cents: 500_000, rounded: false });
    expect(amountForRange(25_000, "once", "2026-12-01", "2026-12-31")).toEqual({ cents: 25_000, rounded: false });
  });

  it("rounds weekly income across a 31-day month half up", () => {
    expect(amountForRange(100, "weekly", "2026-12-01", "2026-12-31")).toEqual({ cents: 442, rounded: true });
  });

  it("uses exact weeks when the range is a whole number of weeks", () => {
    expect(amountForRange(100, "weekly", "2026-12-01", "2026-12-07")).toEqual({ cents: 100, rounded: false });
    expect(amountForRange(100, "weekly", "2026-12-01", "2026-12-28")).toEqual({ cents: 400, rounded: false });
  });

  it("scales a monthly salary across a custom 10-day range", () => {
    expect(amountForRange(30_000, "monthly", "2026-12-01", "2026-12-10")).toEqual({ cents: 9_863, rounded: true });
  });

  it("rejects a range that is not a real date span", () => {
    expect(amountForRange(100, "monthly", "2026-02-31", "2026-03-01")).toBeNull();
  });
});

describe("validateBudgetPlan", () => {
  const today = "2026-12-15";

  it("accepts the deterministic plan for a family profile", () => {
    const profile = family();
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const housing = built.plan.lines.find((line) => line.category === "Housing");
    expect(housing).toMatchObject({ amount: 200_000, locked: true });
    expect(built.plan.savingsGoal).toBe(50_000);
    expect(built.plan.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(500_000);
    expect(validateBudgetPlan(built.plan, profile).ok).toBe(true);
  });

  it("allows a zero-income plan only when nothing is spent", () => {
    const profile = intakeProfileSchema.parse({
      currency: "USD",
      period: "monthly",
      incomeSources: [{ label: "None", amount: 0, frequency: "monthly" }],
      fixedExpenses: [],
      constraints: { savingsTargetPct: 0 },
      intakeConfirmed: true,
    });
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.plan.lines).toEqual([]);
    expect(validateBudgetPlan(built.plan, profile).warnings).toContain("Income for this period is zero.");
  });

  it("refuses a plan when fixed costs exceed income", () => {
    const profile = intakeProfileSchema.parse({
      currency: "USD",
      period: "monthly",
      incomeSources: [{ label: "Stipend", amount: 10_000, frequency: "monthly" }],
      fixedExpenses: [{ label: "Rent", amount: 40_000, frequency: "monthly", category: "Housing" }],
      constraints: { savingsTargetPct: 0 },
      intakeConfirmed: true,
    });
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.errors).toContain("Fixed costs exceed income for this period.");
  });

  it("rejects a locked category that was changed", () => {
    const profile = family();
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const tampered = {
      ...built.plan,
      lines: built.plan.lines.map((line) => (line.category === "Housing" ? { ...line, amount: 150_000 } : line)),
    };
    const check = validateBudgetPlan(tampered, profile);
    expect(check.ok).toBe(false);
    expect(check.errors.some((error) => error.includes("Housing"))).toBe(true);
  });

  it("rejects duplicate categories, a negative line, and an uncovered fixed cost", () => {
    const profile = family();
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const food = built.plan.lines.find((line) => line.category === "Food");
    expect(food).toBeDefined();
    const duplicate = validateBudgetPlan(
      { ...built.plan, lines: [...built.plan.lines, { category: "Food", amount: 1, rationale: "Again" }] },
      profile,
    );
    expect(duplicate.errors.some((error) => error.includes("Duplicate"))).toBe(true);
    const negative = validateBudgetPlan(
      {
        ...built.plan,
        lines: built.plan.lines.map((line) => (line.category === "Food" ? { ...line, amount: -1 } : line)),
      },
      profile,
    );
    expect(negative.ok).toBe(false);
    const uncovered = validateBudgetPlan(
      { ...built.plan, lines: built.plan.lines.filter((line) => line.category !== "Food") },
      profile,
    );
    expect(uncovered.errors.some((error) => error.includes("Food"))).toBe(true);
  });

  it("counts irregular income once and rounds the weekly portion", () => {
    const profile = intakeProfileSchema.parse({
      currency: "USD",
      period: "monthly",
      incomeSources: [
        { label: "Contract", amount: 100, frequency: "weekly" },
        { label: "Bonus", amount: 5_000, frequency: "once" },
      ],
      fixedExpenses: [],
      constraints: { savingsTargetPct: 0 },
      intakeConfirmed: true,
    });
    const built = buildBudgetPlan(profile, today);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.plan.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(442 + 5_000);
    expect(validateBudgetPlan(built.plan, profile).warnings.some((warning) => warning.includes("rounded"))).toBe(true);
  });
});

describe("largestRemainder", () => {
  it("splits leftover cents so the shares sum exactly", () => {
    const shares = largestRemainder(100, [30, 15, 10, 8, 5, 5, 8, 9, 10]);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBe(100);
  });
});

describe("plan helpers", () => {
  it("wraps a plan as a create proposal and diffs category changes", () => {
    const built = buildBudgetPlan(family(), "2026-12-15");
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const proposal = planToProposal(built.plan, "Covers rent, food, and the savings target.");
    expect(proposal.kind).toBe("create_budget");
    expect(proposal.before).toBeNull();
    expect(proposal.after.savingsGoal).toBe(built.plan.savingsGoal);
    const after = {
      ...built.plan,
      savingsGoal: built.plan.savingsGoal + 100,
      lines: built.plan.lines.map((line) => (line.category === "Food" ? { ...line, amount: line.amount + 100 } : line)),
    };
    const food = built.plan.lines.find((line) => line.category === "Food");
    expect(diffPlan(built.plan, after).changes).toEqual([{ category: "Food", before: food?.amount ?? 0, after: (food?.amount ?? 0) + 100 }]);
  });

  it("merges intake answers without dropping earlier fields", () => {
    const merged = mergeIntake(
      { currency: "USD", fixedExpenses: [], constraints: { savingsTargetPct: 0 }, intakeConfirmed: true },
      { period: "weekly", incomeSources: [{ label: "Pay", amount: 20_000, frequency: "weekly" }] },
    );
    expect(merged.currency).toBe("USD");
    expect(merged.period).toBe("weekly");
    expect(completeness(merged).complete).toBe(true);
  });
});

describe("ask_user", () => {
  const questions = {
    questions: [
      { id: "period", prompt: "Which period?", type: "single" as const, options: ["monthly", "weekly"] },
      { id: "rent", prompt: "Monthly rent in cents", type: "currency" as const, min: 0, max: 1_000_000 },
    ],
  };

  it("accepts a complete answer and a skip", () => {
    expect(validateAskUserResult(questions, { skipped: false, answers: [{ id: "period", value: "monthly" }, { id: "rent", value: 120_000 }] }).ok).toBe(true);
    expect(validateAskUserResult(questions, { skipped: true, answers: [] }).ok).toBe(true);
  });

  it("rejects an option that was not offered, too many questions, and a skip that includes answers", () => {
    expect(validateAskUserResult(questions, { skipped: false, answers: [{ id: "period", value: "daily" }, { id: "rent", value: 1 }] }).ok).toBe(false);
    expect(validateAskUserResult(questions, { skipped: true, answers: [{ id: "period", value: "monthly" }] }).ok).toBe(false);
    const tooMany = { questions: [1, 2, 3, 4, 5].map((id) => ({ id: String(id), prompt: "Q", type: "text" as const })) };
    expect(validateAskUserResult(tooMany, { skipped: true, answers: [] }).ok).toBe(false);
  });
});
