import { describe, expect, it } from "vitest";
import { completeness } from "@bo/shared";
import { nextIntakeQuestions } from "./agents/intake";
import { profileFromAnswers } from "./intake-answers";

describe("profileFromAnswers", () => {
  it("saves form answers that are not a nested intake profile", () => {
    const parsed = profileFromAnswers({
      currency: "dollars",
      period: "Monthly",
      incomeLabel: "Salary",
      incomeAmount: "4,500.00",
      incomeFrequency: "every month",
      fixedExpenses: "None",
      savingsTargetPct: "10",
      intakeConfirmed: "Confirm",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.profile).toMatchObject({
      currency: "USD",
      period: "monthly",
      incomeSources: [{ label: "Salary", amount: 450_000, frequency: "monthly" }],
      fixedExpenses: [],
      constraints: { savingsTargetPct: 10 },
      intakeConfirmed: true,
    });
  });

  it("keeps integer cents and converts a decimal dollar amount", () => {
    const cents = profileFromAnswers({ incomeAmount: 450_000, incomeLabel: "Salary", incomeFrequency: "monthly" });
    const dollars = profileFromAnswers({ incomeSources: [{ label: "Salary", amount: 4500.5, frequency: "Monthly" }] });
    expect(cents.ok && cents.profile.incomeSources?.[0]?.amount).toBe(450_000);
    expect(dollars.ok && dollars.profile.incomeSources?.[0]?.amount).toBe(450_050);
  });

  it("asks for the cost instead of rejecting the choice to list one", () => {
    const parsed = profileFromAnswers({
      currency: "USD",
      period: "monthly",
      incomeLabel: "Salary",
      incomeAmount: 450_000,
      incomeFrequency: "monthly",
      fixedExpenses: "I will list them next",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(completeness(parsed.profile).missing).toContain("fixedExpenses");
    expect(nextIntakeQuestions(parsed.profile)?.questions.map((question) => question.id)).toEqual([
      "expenseLabel",
      "expenseAmount",
      "expenseFrequency",
      "expenseCategory",
    ]);
  });

  it("asks a plain question when an answer cannot be used", () => {
    const parsed = profileFromAnswers({ currency: "banana" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/USD/);
    expect(parsed.error).not.toMatch(/intake fields/);
  });
});
