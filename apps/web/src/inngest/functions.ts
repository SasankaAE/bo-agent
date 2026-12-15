import { agentEngine, anthropicModelId, completeObject, categorizeTransactions, embedTexts, recordUsage, runAnalyst, type AgentContext } from "@bo/agents";
import { LimitError } from "@bo/shared";
import { enforceModelLimit } from "@/lib/quota";
import { adminDb, expireTenantProposals, listActiveTenantIds, listDowngradeTenantIds, listProposalExpiryTenantIds, listStaleProposalThreads, updateTenantSubscription, insertUsageEvent } from "./admin-db";
import { inngest } from "./client";

function context(tenantId: string): AgentContext {
  const ctx: AgentContext = {
    tenantId,
    userId: "",
    role: "owner",
    today: new Date().toISOString().slice(0, 10),
    db: adminDb(tenantId),
    run: { startedAt: Date.now(), calls: {}, proposals: 0 },
    beforeModel: () => enforceModelLimit(tenantId, "", "job"),
    persistUsage: (usage) =>
      insertUsageEvent(tenantId, {
        userId: "",
        kind: usage.name,
        model: anthropicModelId(),
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      }),
  };
  ctx.completeObject = (request) =>
    completeObject({
      ...request,
      beforeModel: ctx.beforeModel,
      onUsage: (usage) => recordUsage(ctx, { name: request.name, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }),
    });
  return ctx;
}

async function allowModel(tenantId: string) {
  try {
    await enforceModelLimit(tenantId, "", "job");
    return null;
  } catch (error) {
    if (error instanceof LimitError) return { skipped: error.code };
    throw error;
  }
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
      const skipped = await allowModel(tenantId);
      if (skipped) return skipped;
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
    return step.run("categorize", async () => {
      const skipped = await allowModel(tenantId);
      if (skipped) return skipped;
      return categorizeTransactions(context(tenantId));
    });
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

export const expireProposals = inngest.createFunction(
  { id: "expire-proposals", retries: 2 },
  { cron: "15 6 * * *" },
  async ({ step }) => {
    const tenantIds = await step.run("list-expired-proposals", listProposalExpiryTenantIds);
    for (const tenantId of tenantIds) {
      await step.run(`expire-${tenantId}`, async () => {
        const threads = agentEngine() === "langgraph" ? await listStaleProposalThreads(tenantId) : [];
        const expired = await expireTenantProposals(tenantId);
        if (threads.length > 0) {
          const { runBudgetGraph } = await import("@bo/agents/graph");
          for (const threadId of threads) {
            const store = adminDb(tenantId);
            await runBudgetGraph({
              tenantId,
              userId: "",
              role: "owner",
              today: new Date().toISOString().slice(0, 10),
              chatThreadId: threadId,
              runId: `expire-${threadId}`,
              store,
              resume: { decision: "expired" },
            });
          }
        }
        return { expired, threads: threads.length };
      });
    }
    return { tenants: tenantIds.length };
  },
);

export const pruneGraphCheckpoints = inngest.createFunction(
  { id: "prune-graph-checkpoints", retries: 1 },
  { cron: "0 7 * * 0" },
  async ({ step }) => {
    const days = Number(process.env.LANGGRAPH_CHECKPOINT_DAYS ?? 30);
    return step.run("prune", async () => {
      const { pruneCheckpoints } = await import("@bo/agents/graph");
      return pruneCheckpoints(days);
    });
  },
);

export const downgradePlans = inngest.createFunction(
  { id: "downgrade-plans", retries: 2 },
  { cron: "30 6 * * *" },
  async ({ step }) => {
    const now = new Date().toISOString();
    const tenantIds = await step.run("list-downgrades", () => listDowngradeTenantIds(now));
    for (const tenantId of tenantIds) {
      await step.run(`downgrade-${tenantId}`, () => updateTenantSubscription(tenantId, { plan: "free" }));
    }
    return { tenants: tenantIds.length };
  },
);
