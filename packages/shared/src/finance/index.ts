import { inclusiveDays, monthKey, shiftMonth } from "./dates";

export { dedupeHash, normalizeDescription, sha256Hex } from "./hash";
export { formatDayNumber, inclusiveDays, monthKey, parseIsoDate, parseUserDate, shiftMonth } from "./dates";

export type VarianceStatus = "under" | "near" | "over";

export type BudgetLineAmount = {
  category: string;
  amountCents: number;
  locked?: boolean;
};

export type LedgerTransaction = {
  occurredOn: string;
  amountCents: number;
  category: string | null;
};

export type CategoryVariance = {
  category: string;
  budgeted: number;
  actual: number;
  variance: number;
  pctUsed: number | null;
  status: VarianceStatus;
};

export type DateRange = {
  start: string;
  end: string;
};

export type TrendPoint = {
  month: string;
  spend: number;
  income: number;
};

export type Reallocation = {
  from: string;
  to: string;
  amount: number;
  reason: string;
};

export type ReallocationOptions = {
  elapsedDays: number;
  periodDays: number;
  lockedCategories?: readonly string[];
  minimumCents?: number;
};

function inRange(occurredOn: string, range: DateRange): boolean {
  return occurredOn >= range.start && occurredOn <= range.end;
}

export function netSpend(amountCents: readonly number[]): number {
  let total = 0;
  for (const amount of amountCents) total -= amount;
  return total;
}

export function percentUsed(actual: number, budgeted: number): number | null {
  if (budgeted <= 0) return null;
  const numerator = actual * 100;
  const half = Math.floor(budgeted / 2);
  const sign = numerator < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(numerator) + half) / budgeted);
}

function statusFor(actual: number, budgeted: number): VarianceStatus {
  if (budgeted <= 0) return actual > 0 ? "over" : "under";
  if (actual > budgeted) return "over";
  const used = percentUsed(actual, budgeted);
  if (used !== null && used >= 90) return "near";
  return "under";
}

export function computeVariance(
  budgetLines: readonly BudgetLineAmount[],
  transactions: readonly LedgerTransaction[],
): CategoryVariance[] {
  const actuals = new Map<string, number>();
  for (const line of budgetLines) {
    if (!actuals.has(line.category)) actuals.set(line.category, 0);
  }
  for (const transaction of transactions) {
    if (!transaction.category) continue;
    actuals.set(transaction.category, (actuals.get(transaction.category) ?? 0) - transaction.amountCents);
  }

  const budgeted = new Map<string, number>();
  for (const line of budgetLines) {
    budgeted.set(line.category, (budgeted.get(line.category) ?? 0) + line.amountCents);
  }

  const categories = [...actuals.keys()].sort((left, right) => left.localeCompare(right));
  return categories.map((category) => {
    const budget = budgeted.get(category) ?? 0;
    const actual = actuals.get(category) ?? 0;
    return {
      category,
      budgeted: budget,
      actual,
      variance: budget - actual,
      pctUsed: percentUsed(actual, budget),
      status: statusFor(actual, budget),
    };
  });
}

export function spendByCategory(
  transactions: readonly LedgerTransaction[],
  range: DateRange,
): { category: string; amountCents: number }[] {
  const totals = new Map<string, number>();
  for (const transaction of transactions) {
    if (!transaction.category || !inRange(transaction.occurredOn, range)) continue;
    totals.set(transaction.category, (totals.get(transaction.category) ?? 0) - transaction.amountCents);
  }
  return [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([category, amountCents]) => ({ category, amountCents }));
}

export function monthlyTrend(
  transactions: readonly LedgerTransaction[],
  months: number,
  until?: string,
): TrendPoint[] {
  if (months <= 0) return [];
  const endMonth = until ? monthKey(until) : latestMonth(transactions);
  if (!endMonth) return [];

  const points: TrendPoint[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const month = shiftMonth(endMonth, -offset);
    if (!month) continue;
    points.push({ month, spend: 0, income: 0 });
  }

  const byMonth = new Map(points.map((point) => [point.month, point]));
  for (const transaction of transactions) {
    const month = monthKey(transaction.occurredOn);
    const point = month ? byMonth.get(month) : undefined;
    if (!point) continue;
    if (transaction.amountCents < 0) point.spend += -transaction.amountCents;
    if (transaction.amountCents > 0) point.income += transaction.amountCents;
  }
  return points;
}

function latestMonth(transactions: readonly LedgerTransaction[]): string | null {
  let latest = "";
  for (const transaction of transactions) {
    if (transaction.occurredOn > latest) latest = transaction.occurredOn;
  }
  return latest ? monthKey(latest) : null;
}

function divRound(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  const sign = numerator < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(numerator) + Math.floor(denominator / 2)) / denominator);
}

export function forecastMonthEnd(
  transactions: readonly LedgerTransaction[],
  today: string,
  budgetPeriod: DateRange,
): { category: string; forecastCents: number }[] {
  const periodDays = inclusiveDays(budgetPeriod.start, budgetPeriod.end);
  if (periodDays === null) return [];

  let elapsed = 0;
  if (today < budgetPeriod.start) elapsed = 0;
  else if (today >= budgetPeriod.end) elapsed = periodDays;
  else elapsed = inclusiveDays(budgetPeriod.start, today) ?? 0;

  const actuals = new Map<string, number>();
  for (const transaction of transactions) {
    if (!transaction.category || !inRange(transaction.occurredOn, budgetPeriod)) continue;
    if (elapsed === 0) {
      if (!actuals.has(transaction.category)) actuals.set(transaction.category, 0);
      continue;
    }
    if (transaction.occurredOn > today) continue;
    actuals.set(transaction.category, (actuals.get(transaction.category) ?? 0) - transaction.amountCents);
  }

  return [...actuals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([category, actual]) => ({
      category,
      forecastCents: elapsed === 0 ? 0 : divRound(actual * periodDays, elapsed),
    }));
}

export function suggestReallocation(
  variances: readonly CategoryVariance[],
  options: ReallocationOptions,
): Reallocation[] {
  const minimum = options.minimumCents ?? 0;
  if (options.periodDays <= 0 || options.elapsedDays * 100 < options.periodDays * 70) return [];
  const locked = new Set(options.lockedCategories ?? []);

  const sources = variances
    .filter((row) => !locked.has(row.category) && row.budgeted > 0 && (row.pctUsed ?? 0) < 60)
    .map((row) => ({
      category: row.category,
      movable: Math.max(0, row.budgeted - Math.max(minimum, Math.max(row.actual, 0))),
    }))
    .filter((row) => row.movable > 0)
    .sort((left, right) => right.movable - left.movable || left.category.localeCompare(right.category));

  const targets = variances
    .filter((row) => !locked.has(row.category) && row.status === "over")
    .map((row) => ({ category: row.category, need: Math.max(0, row.actual - row.budgeted) }))
    .filter((row) => row.need > 0)
    .sort((left, right) => right.need - left.need || left.category.localeCompare(right.category));

  const moves: Reallocation[] = [];
  let sourceIndex = 0;
  let targetIndex = 0;
  while (sourceIndex < sources.length && targetIndex < targets.length) {
    const source = sources[sourceIndex];
    const target = targets[targetIndex];
    if (!source || !target) break;
    const amount = Math.min(source.movable, target.need);
    if (amount > 0) {
      moves.push({
        from: source.category,
        to: target.category,
        amount,
        reason: `Unused ${source.category} budget covers ${target.category}.`,
      });
      source.movable -= amount;
      target.need -= amount;
    }
    if (source.movable === 0) sourceIndex += 1;
    if (target.need === 0) targetIndex += 1;
  }
  return moves;
}
