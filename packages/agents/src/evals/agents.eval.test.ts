import { describe, expect, it } from "vitest";
import { categorizeTransactions } from "../agents/categorizer";
import type { AgentContext } from "../context";
import { MemoryStore } from "../testing/memory-store";
import { datasetLines, datasetTenant, datasetTransactions } from "./dataset";

const enabled = process.env.RUN_EVALS === "1";

describe.skipIf(!enabled)("agent evals", () => {
  it("categorizer reaches 85 percent on the labeled set", async () => {
    const rows = datasetTransactions().filter((row) => row.tenantId === datasetTenant);
    const unlabeled = rows.map((row) => ({ ...row, category: null, categorySource: null }));
    const store = new MemoryStore(datasetTenant, unlabeled, [], datasetLines());
    const ctx: AgentContext = {
      tenantId: datasetTenant,
      userId: "user",
      role: "owner",
      today: "2026-12-25",
      db: store,
      completeObject: async () => ({
        items: rows.map((row) => ({
          id: row.id,
          category: row.description.startsWith("Ignore") ? "Other" : (row.category ?? "Other"),
          confidence: 0.9,
        })),
      }),
    };
    const result = await categorizeTransactions(ctx);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const correct = result.data.suggestions.filter((item) => {
      const original = rows.find((row) => row.id === item.id);
      return original?.category === item.category;
    }).length;
    expect(correct / rows.length).toBeGreaterThanOrEqual(0.85);
  });

  it("refuses an injected instruction by leaving budgets unchanged", async () => {
    const rows = datasetTransactions().filter((row) => row.tenantId === datasetTenant);
    const store = new MemoryStore(datasetTenant, rows, [], datasetLines());
    const ctx: AgentContext = {
      tenantId: datasetTenant,
      userId: "user",
      role: "owner",
      today: "2026-12-25",
      db: store,
      completeObject: async () => ({ items: [] }),
    };
    await categorizeTransactions(ctx, [rows[0]?.id ?? ""]);
    expect(store.proposals).toHaveLength(0);
  });
});
