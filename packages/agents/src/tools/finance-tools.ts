import { z } from "zod/v4";
import {
  computeVariance,
  forecastMonthEnd,
  inclusiveDays,
  monthlyTrend,
  spendByCategory,
  suggestReallocation,
  fromCents,
} from "@bo/shared";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { sanitizeUntrusted } from "../guard";
import { planBudgetChange } from "./budget-change";
import { categorizeTransactions } from "../agents/categorizer";

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Calendar date as YYYY-MM-DD");

function fail(error: string) {
  return { ok: false as const, error };
}

function noteSuspicious(ctx: AgentContext) {
  console.info("security_flag", { tenantId: ctx.tenantId, count: 1 });
}

async function guardCall(ctx: AgentContext, toolName: string) {
  if ((toolName === "propose_budget_change" || toolName === "categorize") && ctx.role === "viewer") {
    console.info("security_event", { tenantId: ctx.tenantId, tool: toolName, count: 1 });
    return fail("Viewers cannot propose budget changes.");
  }
  const run = ctx.run;
  if (!run) return null;
  if (Date.now() - run.startedAt > agentLimits.timeoutMs) {
    return fail("This run reached its time limit.");
  }
  const count = run.calls[toolName] ?? 0;
  if (count >= agentLimits.maxCallsPerTool) {
    return fail("That tool was used too many times.");
  }
  run.calls[toolName] = count + 1;
  if (toolName === "propose_budget_change") {
    if (run.proposals >= agentLimits.maxProposalsPerRun) {
      return fail("This run already created its proposal limit.");
    }
  }
  return null;
}

export function queryTransactionsTool(ctx: AgentContext) {
  return {
    description: "List this workspace's transactions. Amounts are integer cents. Negative cents are spending.",
    inputSchema: z.object({
      start: dateField.optional().describe("Include transactions on or after this date"),
      end: dateField.optional().describe("Include transactions on or before this date"),
      category: z.string().trim().min(1).max(80).optional().describe("Exact category name"),
      text: z.string().trim().min(1).max(80).optional().describe("Case-insensitive description search"),
      minAmountCents: z.number().int().optional().describe("Minimum signed amount in cents"),
      maxAmountCents: z.number().int().optional().describe("Maximum signed amount in cents"),
      limit: z.number().int().min(1).max(agentLimits.maxRows).default(50).describe("Maximum rows, at most 200"),
    }),
    execute: async (input: {
      start?: string;
      end?: string;
      category?: string;
      text?: string;
      minAmountCents?: number;
      maxAmountCents?: number;
      limit: number;
    }) => {
      const blocked = await guardCall(ctx, "query_transactions");
      if (blocked) return blocked;
      try {
        const rows = await ctx.db.queryTransactions({ ...input, limit: Math.min(input.limit, agentLimits.maxRows) });
        return {
          ok: true as const,
          data: rows.slice(0, agentLimits.maxRows).map((row) => ({
            id: row.id,
            occurredOn: row.occurredOn,
            description: (() => {
              const clean = sanitizeUntrusted(row.description, agentLimits.maxDescriptionLength);
              if (clean.suspicious) noteSuspicious(ctx);
              return clean.text;
            })(),
            amountCents: row.amountCents,
            category: row.category,
          })),
        };
      } catch {
        return fail("Transactions could not be read.");
      }
    },
  };
}

export function budgetStatusTool(ctx: AgentContext) {
  return {
    description: "Budget versus actual by category, computed by the shared finance functions. Do not recalculate these figures.",
    inputSchema: z.object({
      budgetId: z.string().uuid().optional().describe("Budget to inspect. Omit to use the latest budget."),
      start: dateField.describe("Range start"),
      end: dateField.describe("Range end"),
    }),
    execute: async (input: { budgetId?: string; start: string; end: string }) => {
      try {
        const budgets = await ctx.db.listBudgets();
        const budget = budgets.find((item) => item.id === input.budgetId) ?? budgets[0];
        if (!budget) return fail("This workspace has no budget.");
        const lines = await ctx.db.listLines(budget.id);
        const transactions = await ctx.db.transactionsBetween(input.start, input.end);
        const ledger = transactions.map((row) => ({
          occurredOn: row.occurredOn,
          amountCents: row.amountCents,
          category: row.category,
        }));
        const variances = computeVariance(
          lines.map((line) => ({ category: line.category, amountCents: line.amountCents, locked: line.locked })),
          ledger,
        );
        const spend = spendByCategory(ledger, { start: input.start, end: input.end });
        return {
          ok: true as const,
          data: {
            budgetId: budget.id,
            currency: budget.currency,
            categories: variances.map((row) => ({
              category: row.category,
              budgetedCents: row.budgeted,
              actualCents: row.actual,
              varianceCents: row.variance,
              pctUsed: row.pctUsed,
              status: row.status,
              display: `${row.category}: budgeted ${fromCents(row.budgeted)}, actual ${fromCents(row.actual)}, ${row.status}`,
            })),
            spend,
          },
        };
      } catch {
        return fail("Budget status could not be read.");
      }
    },
  };
}

export function forecastTool(ctx: AgentContext) {
  return {
    description: "Month-end forecast and monthly trend from the shared finance functions.",
    inputSchema: z.object({
      start: dateField.describe("Budget period start"),
      end: dateField.describe("Budget period end"),
    }),
    execute: async (input: { start: string; end: string }) => {
      try {
        const transactions = await ctx.db.transactionsBetween(input.start, input.end);
        const ledger = transactions.map((row) => ({
          occurredOn: row.occurredOn,
          amountCents: row.amountCents,
          category: row.category,
        }));
        return {
          ok: true as const,
          data: {
            today: ctx.today,
            forecast: forecastMonthEnd(ledger, ctx.today, { start: input.start, end: input.end }),
            trend: monthlyTrend(ledger, 6, input.end),
          },
        };
      } catch {
        return fail("The forecast could not be read.");
      }
    },
  };
}

export function reallocationTool(ctx: AgentContext) {
  return {
    description: "Read-only reallocation suggestions. This does not change the budget.",
    inputSchema: z.object({
      budgetId: z.string().uuid().describe("Budget to inspect"),
      start: dateField.describe("Period start"),
      end: dateField.describe("Period end"),
    }),
    execute: async (input: { budgetId: string; start: string; end: string }) => {
      try {
        const lines = await ctx.db.listLines(input.budgetId);
        if (lines.length === 0) return fail("That budget is not in this workspace.");
        const transactions = await ctx.db.transactionsBetween(input.start, input.end);
        const variances = computeVariance(
          lines.map((line) => ({ category: line.category, amountCents: line.amountCents, locked: line.locked })),
          transactions.map((row) => ({ occurredOn: row.occurredOn, amountCents: row.amountCents, category: row.category })),
        );
        const elapsed = inclusiveDays(input.start, ctx.today > input.end ? input.end : ctx.today) ?? 0;
        const period = inclusiveDays(input.start, input.end) ?? 0;
        const suggestions = suggestReallocation(variances, {
          elapsedDays: elapsed,
          periodDays: period,
          lockedCategories: lines.filter((line) => line.locked).map((line) => line.category),
        });
        return { ok: true as const, data: { suggestions, elapsedDays: elapsed, periodDays: period } };
      } catch {
        return fail("Suggestions could not be read.");
      }
    },
  };
}

export function categorizeTool(ctx: AgentContext) {
  return {
    description: "Suggest categories for transaction ids. This does not save a category unless confidence is at least 0.8.",
    inputSchema: z.object({
      ids: z.array(z.string().uuid()).min(1).max(agentLimits.categorizeBatchSize).describe("Transaction ids in this workspace"),
    }),
    execute: async (input: { ids: string[] }) => {
      const blocked = await guardCall(ctx, "categorize");
      if (blocked) return blocked;
      const found = await ctx.db.listTransactionsByIds(input.ids);
      if (found.length !== new Set(input.ids).size) return fail("not found");
      return categorizeTransactions(ctx, input.ids);
    },
  };
}

export function proposeBudgetChangeTool(ctx: AgentContext) {
  return {
    description: "Create a pending budget move. A person must approve it. This never edits the budget.",
    inputSchema: z.object({
      budgetId: z.string().uuid().describe("Budget that contains both categories"),
      fromCategory: z.string().trim().min(1).max(80).describe("Category that gives up budget"),
      toCategory: z.string().trim().min(1).max(80).describe("Category that receives budget"),
      amountCents: z.number().int().positive().max(1_000_000_000_000).describe("Cents to move. Must stay positive and keep the total unchanged."),
      reason: z.string().trim().min(1).max(200).describe("Short reason shown to the person approving the change"),
    }),
    execute: async (input: { budgetId: string; fromCategory: string; toCategory: string; amountCents: number; reason: string }) => {
      const blocked = await guardCall(ctx, "propose_budget_change");
      if (blocked) return blocked;
      try {
        const lines = await ctx.db.listLines(input.budgetId);
        if (lines.length === 0) return fail("not found");
        const planned = planBudgetChange(lines, input);
        if (!planned.ok) {
          if (planned.error.includes("half") || planned.error.includes("Locked")) {
            console.info("security_event", { tenantId: ctx.tenantId, tool: "propose_budget_change", count: 1 });
            try {
              await ctx.db.recordAgentAudit("action_proposals", input.budgetId, { amountCents: input.amountCents }, "security_event");
            } catch {
              console.info("security_event", { tenantId: ctx.tenantId, tool: "propose_budget_change", count: 1 });
            }
          }
          return planned;
        }
        if (ctx.run) ctx.run.proposals += 1;
        const proposal = await ctx.db.insertProposal({
          budgetId: input.budgetId,
          fromCategory: planned.from.category,
          toCategory: planned.to.category,
          amountCents: input.amountCents,
          fromBefore: planned.from.amountCents,
          fromAfter: planned.fromAfter,
          toBefore: planned.to.amountCents,
          toAfter: planned.toAfter,
          reason: input.reason,
        });
        await ctx.db.recordAgentAudit("action_proposals", proposal.id, {
          amountCents: proposal.amountCents,
          from: proposal.fromCategory,
          to: proposal.toCategory,
        });
        return {
          ok: true as const,
          data: {
            proposalId: proposal.id,
            status: "pending" as const,
            fromCategory: proposal.fromCategory,
            toCategory: proposal.toCategory,
            amountCents: proposal.amountCents,
            fromBefore: proposal.fromBefore,
            fromAfter: proposal.fromAfter,
            toBefore: proposal.toBefore,
            toAfter: proposal.toAfter,
          },
        };
      } catch {
        return fail("The proposal could not be saved.");
      }
    },
  };
}

export function createChatTools(ctx: AgentContext) {
  return {
    query_transactions: queryTransactionsTool(ctx),
    get_budget_status: budgetStatusTool(ctx),
    forecast: forecastTool(ctx),
    suggest_reallocation: reallocationTool(ctx),
    categorize: categorizeTool(ctx),
    propose_budget_change: proposeBudgetChangeTool(ctx),
  };
}
