import { completeObject, categorizeTransactions, embedTexts, runAnalyst, type AgentContext } from "@bo/agents";
import { adminDb, listActiveTenantIds } from "./admin-db";
import { inngest } from "./client";

function context(tenantId: string): AgentContext {
  return {
    tenantId,
    userId: "",
    role: "owner",
    today: new Date().toISOString().slice(0, 10),
    db: adminDb(tenantId),
    completeObject,
  };
}

export const weeklyAnalysis = inngest.createFunction(
  { id: "weekly-analysis", retries: 2 },
  { cron: "0 6 * * 1" },
  async ({ step }) => {
    const tenantIds = await step.run("list-tenants", listActiveTenantIds);
    const week = new Date().toISOString().slice(0, 10);
    if (tenantIds.length === 0) return { tenants: 0 };
    await step.sendEvent(
      "fan-out",
      tenantIds.map((tenantId) => ({
        name: "budget/analysis.requested" as const,
        data: { tenantId, key: `${tenantId}-${week}` },
      })),
    );
    return { tenants: tenantIds.length };
  },
);

export const analyzeTenant = inngest.createFunction(
  { id: "analyze-tenant", retries: 2, concurrency: 2, idempotency: "event.data.key" },
  { event: "budget/analysis.requested" },
  async ({ event, step }) => {
    const tenantId = String(event.data.tenantId ?? "");
    return step.run("analyze", async () => {
      const ctx = context(tenantId);
      const budgets = await ctx.db.listBudgets();
      const budget = budgets[0];
      if (!budget) return { skipped: true };
      const result = await runAnalyst(ctx, { budgetId: budget.id, start: budget.periodStart, end: budget.periodEnd });
      return { ok: result.ok, proposals: result.ok ? result.data.proposalIds.length : 0 };
    });
  },
);

export const categorizeBatch = inngest.createFunction(
  { id: "categorize-batch", retries: 2, concurrency: 2, idempotency: "event.data.key" },
  { event: "budget/categorize.requested" },
  async ({ event, step }) => {
    const tenantId = String(event.data.tenantId ?? "");
    return step.run("categorize", async () => categorizeTransactions(context(tenantId)));
  },
);

export const embeddingBackfill = inngest.createFunction(
  { id: "embedding-backfill", retries: 2, concurrency: 1 },
  { event: "budget/embeddings.requested" },
  async ({ event, step }) => {
    const tenantId = String(event.data.tenantId ?? "");
    return step.run("embed", async () => {
      const db = adminDb(tenantId);
      const missing = await db.listMissingEmbeddings(50);
      if (missing.length === 0) return { updated: 0 };
      const vectors = await embedTexts(missing.map((row) => row.description));
      for (let index = 0; index < missing.length; index += 1) {
        const row = missing[index];
        const vector = vectors[index];
        if (!row || !vector) continue;
        await db.saveEmbedding(row.description, vector);
      }
      return { updated: missing.length };
    });
  },
);
