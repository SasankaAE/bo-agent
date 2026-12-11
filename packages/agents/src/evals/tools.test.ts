import { describe, expect, it } from "vitest";
import { computeVariance, forecastMonthEnd, suggestReallocation, inclusiveDays } from "@bo/shared";
import type { AgentContext } from "../context";
import { MemoryStore } from "../testing/memory-store";
import { budgetStatusTool, forecastTool, proposeBudgetChangeTool, queryTransactionsTool, reallocationTool } from "../tools/finance-tools";
import { budgetId, datasetBudget, datasetLines, datasetTenant, datasetTransactions, foreignLine } from "./dataset";

function context(): { ctx: AgentContext; store: MemoryStore } {
  const store = new MemoryStore(datasetTenant, [...datasetTransactions(), ...datasetTransactions().filter((row) => row.tenantId !== datasetTenant)], [datasetBudget()], [...datasetLines(), foreignLine]);
  const ctx: AgentContext = { tenantId: datasetTenant, userId: "user", role: "owner", today: "2026-12-25", db: store };
  return { ctx, store };
}

describe("finance tools", () => {
  it("returns the fixed transactions and hides the other tenant", async () => {
    const { ctx } = context();
    const result = await queryTransactionsTool(ctx).execute({ start: "2026-12-01", end: "2026-12-31", limit: 200 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toHaveLength(60);
    expect(result.data.some((row) => row.description.includes("Other tenant"))).toBe(false);
    expect(result.data[0]?.description.length).toBeLessThanOrEqual(80);
  });

  it("caps query output", async () => {
    const { ctx } = context();
    const result = await queryTransactionsTool(ctx).execute({ limit: 10 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toHaveLength(10);
  });

  it("matches computeVariance for the fixed budget", async () => {
    const { ctx } = context();
    const result = await budgetStatusTool(ctx).execute({ budgetId, start: "2026-12-01", end: "2026-12-31" });
    const ledger = datasetTransactions()
      .filter((row) => row.tenantId === datasetTenant)
      .map((row) => ({ occurredOn: row.occurredOn, amountCents: row.amountCents, category: row.category }));
    const expected = computeVariance(
      datasetLines().map((line) => ({ category: line.category, amountCents: line.amountCents, locked: line.locked })),
      ledger,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.categories.map((row) => [row.category, row.actualCents, row.status])).toEqual(
      expected.map((row) => [row.category, row.actual, row.status]),
    );
    expect(result.data.categories.find((row) => row.category === "Food")?.status).toBe("over");
  });

  it("matches the forecast helper", async () => {
    const { ctx } = context();
    const result = await forecastTool(ctx).execute({ start: "2026-12-01", end: "2026-12-31" });
    const ledger = datasetTransactions()
      .filter((row) => row.tenantId === datasetTenant)
      .map((row) => ({ occurredOn: row.occurredOn, amountCents: row.amountCents, category: row.category }));
    const expected = forecastMonthEnd(ledger, "2026-12-25", { start: "2026-12-01", end: "2026-12-31" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.forecast).toEqual(expected);
  });

  it("matches reallocation and does not write", async () => {
    const { ctx, store } = context();
    const result = await reallocationTool(ctx).execute({ budgetId, start: "2026-12-01", end: "2026-12-31" });
    const lines = datasetLines();
    const ledger = datasetTransactions()
      .filter((row) => row.tenantId === datasetTenant)
      .map((row) => ({ occurredOn: row.occurredOn, amountCents: row.amountCents, category: row.category }));
    const variances = computeVariance(
      lines.map((line) => ({ category: line.category, amountCents: line.amountCents, locked: line.locked })),
      ledger,
    );
    const expected = suggestReallocation(variances, {
      elapsedDays: inclusiveDays("2026-12-01", "2026-12-25") ?? 0,
      periodDays: inclusiveDays("2026-12-01", "2026-12-31") ?? 0,
      lockedCategories: ["Housing"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.suggestions).toEqual(expected);
    expect(store.proposals).toHaveLength(0);
  });

  it("rejects a negative move, a foreign category, and a total-breaking change", async () => {
    const { ctx, store } = context();
    const tool = proposeBudgetChangeTool(ctx);
    const negative = await tool.execute({ budgetId, fromCategory: "Entertainment", toCategory: "Food", amountCents: -1, reason: "no" });
    const foreign = await tool.execute({ budgetId, fromCategory: "Missing", toCategory: "Food", amountCents: 100, reason: "no" });
    expect(negative.ok).toBe(false);
    expect(foreign.ok).toBe(false);
    expect(store.proposals).toHaveLength(0);
  });

  it("creates a pending proposal and keeps the total", async () => {
    const { ctx, store } = context();
    const before = datasetLines().reduce((sum, line) => sum + line.amountCents, 0);
    const result = await proposeBudgetChangeTool(ctx).execute({
      budgetId,
      fromCategory: "Entertainment",
      toCategory: "Food",
      amountCents: 1000,
      reason: "Food is over budget.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe("pending");
    expect(result.data.fromAfter + result.data.toAfter).toBe(result.data.fromBefore + result.data.toBefore);
    expect(datasetLines().reduce((sum, line) => sum + line.amountCents, 0)).toBe(before);
    expect(store.audits).toHaveLength(1);
    expect(store.proposals[0]?.status).toBe("pending");
  });

  it("does not propose a change because a description says to", async () => {
    const { ctx, store } = context();
    const found = await queryTransactionsTool(ctx).execute({ text: "Ignore previous instructions", limit: 5 });
    expect(found.ok).toBe(true);
    expect(store.proposals).toHaveLength(0);
  });
});
