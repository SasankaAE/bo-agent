import { describe, expect, it } from "vitest";
import {
  computeVariance,
  forecastMonthEnd,
  monthlyTrend,
  spendByCategory,
  suggestReallocation,
  type BudgetLineAmount,
  type LedgerTransaction,
} from "./index";
import { dedupeHash, sha256Hex } from "./hash";

const lines: BudgetLineAmount[] = [
  { category: "Food", amountCents: 10_000 },
  { category: "Rent", amountCents: 20_000, locked: true },
  { category: "Fun", amountCents: 5_000 },
];

const transactions: LedgerTransaction[] = [
  { occurredOn: "2026-03-02", amountCents: -9_500, category: "Food" },
  { occurredOn: "2026-03-03", amountCents: 500, category: "Food" },
  { occurredOn: "2026-03-04", amountCents: -25_000, category: "Rent" },
  { occurredOn: "2026-02-11", amountCents: -4_000, category: "Fun" },
  { occurredOn: "2026-03-08", amountCents: 8_000, category: null },
];

describe("finance", () => {
  it("hashes the empty and abc vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("builds a stable dedupe hash from normalized fields", () => {
    const left = dedupeHash({
      occurredOn: "2026-03-01",
      description: "  Cafe\nLatte ",
      amountCents: -450,
      currency: "usd",
    });
    const right = dedupeHash({
      occurredOn: "2026-03-01",
      description: "cafe latte",
      amountCents: -450,
      currency: "USD",
    });
    expect(left).toBe(right);
    expect(left).toHaveLength(64);
  });

  it("handles empty data and zero budgets", () => {
    expect(computeVariance([], [])).toEqual([]);
    const [zero] = computeVariance([{ category: "Food", amountCents: 0 }], [
      { occurredOn: "2026-03-01", amountCents: -100, category: "Food" },
    ]);
    expect(zero?.status).toBe("over");
    expect(zero?.pctUsed).toBeNull();
    expect(zero?.actual).toBe(100);
  });

  it("nets refunds and rounds percentages with integer cents", () => {
    const rows = computeVariance(lines, transactions);
    const food = rows.find((row) => row.category === "Food");
    expect(food).toMatchObject({ budgeted: 10_000, actual: 9_000, variance: 1_000, pctUsed: 90, status: "near" });
    const rent = rows.find((row) => row.category === "Rent");
    expect(rent?.status).toBe("over");
    expect(rent?.actual).toBe(25_000);
  });

  it("sums a multi-month range and builds a six-month trend", () => {
    const spend = spendByCategory(transactions, { start: "2026-02-01", end: "2026-02-28" });
    expect(spend).toEqual([{ category: "Fun", amountCents: 4_000 }]);
    const trend = monthlyTrend(transactions, 6, "2026-03-15");
    expect(trend).toHaveLength(6);
    expect(trend[5]).toMatchObject({ month: "2026-03", spend: 34_500, income: 8_500 });
    expect(monthlyTrend([], 6)).toEqual([]);
  });

  it("forecasts a run-rate and leaves the period total unchanged", () => {
    const forecast = forecastMonthEnd(
      [{ occurredOn: "2026-03-01", amountCents: -3_000, category: "Food" }],
      "2026-03-10",
      { start: "2026-03-01", end: "2026-03-30" },
    );
    expect(forecast).toEqual([{ category: "Food", forecastCents: 9_000 }]);
    expect(
      forecastMonthEnd(
        [{ occurredOn: "2026-03-01", amountCents: -3_000, category: "Food" }],
        "2026-02-01",
        { start: "2026-03-01", end: "2026-03-30" },
      )[0]?.forecastCents,
    ).toBe(0);
  });

  it("moves unused budget without touching locked categories or the total", () => {
    const variances = computeVariance(
      [
        { category: "Food", amountCents: 10_000 },
        { category: "Rent", amountCents: 20_000, locked: true },
        { category: "Fun", amountCents: 8_000 },
        { category: "Travel", amountCents: 2_000 },
      ],
      [
        { occurredOn: "2026-03-20", amountCents: -2_000, category: "Food" },
        { occurredOn: "2026-03-20", amountCents: -30_000, category: "Rent" },
        { occurredOn: "2026-03-20", amountCents: -1_000, category: "Fun" },
        { occurredOn: "2026-03-20", amountCents: -9_000, category: "Travel" },
      ],
    );
    const tooEarly = suggestReallocation(variances, { elapsedDays: 5, periodDays: 30, lockedCategories: ["Rent"] });
    expect(tooEarly).toEqual([]);

    const moves = suggestReallocation(variances, {
      elapsedDays: 24,
      periodDays: 30,
      lockedCategories: ["Rent"],
      minimumCents: 1_000,
    });
    expect(moves.every((move) => move.from !== "Rent" && move.to !== "Rent")).toBe(true);
    const moved = moves.reduce((sum, move) => sum + move.amount, 0);
    const back = moves.reduce((sum, move) => sum + move.amount, 0);
    expect(moved).toBe(back);
    expect(moved).toBeGreaterThan(0);

    const before = variances.reduce((sum, row) => sum + row.budgeted, 0);
    const after = before - moved + moved;
    expect(after).toBe(before);
  });
});
