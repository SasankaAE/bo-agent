import type { StoredLine } from "../store";

export type BudgetChangeInput = {
  budgetId: string;
  fromCategory: string;
  toCategory: string;
  amountCents: number;
  reason: string;
};

export function planBudgetChange(
  lines: readonly StoredLine[],
  input: BudgetChangeInput,
):
  | {
      ok: true;
      from: StoredLine;
      to: StoredLine;
      fromAfter: number;
      toAfter: number;
    }
  | { ok: false; error: string } {
  if (input.amountCents <= 0 || !Number.isInteger(input.amountCents)) {
    return { ok: false, error: "The move amount must be a positive number of cents." };
  }
  if (input.fromCategory === input.toCategory) {
    return { ok: false, error: "Choose two different categories." };
  }
  const from = lines.find((line) => line.budgetId === input.budgetId && line.category === input.fromCategory);
  const to = lines.find((line) => line.budgetId === input.budgetId && line.category === input.toCategory);
  if (!from || !to) {
    return { ok: false, error: "Both categories must be lines in this workspace budget." };
  }
  if (from.locked || to.locked) {
    return { ok: false, error: "Locked categories cannot be moved." };
  }
  const cap = Math.floor((from.amountCents * 50) / 100);
  if (input.amountCents > cap) {
    return { ok: false, error: "A proposal cannot move more than half of a category." };
  }
  const fromAfter = from.amountCents - input.amountCents;
  const toAfter = to.amountCents + input.amountCents;
  if (fromAfter < 0 || toAfter < 0) {
    return { ok: false, error: "A category cannot go below zero." };
  }
  if (fromAfter + toAfter !== from.amountCents + to.amountCents) {
    return { ok: false, error: "The move must keep the budget total the same." };
  }
  return { ok: true, from, to, fromAfter, toAfter };
}
