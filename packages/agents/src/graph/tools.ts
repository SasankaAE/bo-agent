import type { MemberRole } from "@bo/shared";
import type { AgentContext } from "../context";
import { budgetStatusTool, createChatTools } from "../tools/finance-tools";

const readOnlyTools = new Set(["query_transactions", "get_budget_status", "forecast", "suggest_reallocation", "get_intake_profile", "get_budget_overview"]);

export function graphToolNames(role: MemberRole): string[] {
  const names = Object.keys(createChatTools(toolContext(role)));
  const withOverview = [...names, "get_budget_overview"];
  if (role === "viewer") return withOverview.filter((name) => readOnlyTools.has(name));
  return withOverview;
}

/** Combined read used by the analyst node so one call covers the active budget. */
export async function getBudgetOverview(ctx: AgentContext) {
  const budgets = await ctx.db.listBudgets();
  const budget = budgets[0];
  if (!budget) return { ok: true as const, data: { budgets: 0 } };
  return budgetStatusTool(ctx).execute({ budgetId: budget.id, start: budget.periodStart, end: budget.periodEnd });
}

function toolContext(role: MemberRole): AgentContext {
  return {
    tenantId: "tool-preview",
    userId: "tool-preview",
    role,
    today: "2026-12-15",
    db: {
      listBudgets: async () => [],
      listLines: async () => [],
      queryTransactions: async () => [],
      transactionsBetween: async () => [],
      insertProposal: async () => {
        throw new Error("preview");
      },
      recordAgentAudit: async () => undefined,
      listUncategorized: async () => [],
      listTransactionsByIds: async () => [],
      setAgentCategory: async () => undefined,
      knownCategories: async () => [],
      matchMemory: async () => [],
      saveEmbedding: async () => undefined,
      listMissingEmbeddings: async () => [],
      getIntake: async () => null,
      saveIntake: async () => {
        throw new Error("preview");
      },
      insertPlanProposal: async () => {
        throw new Error("preview");
      },
      insertRun: async () => ({ id: "preview" }),
      updateRun: async () => undefined,
      insertMessage: async () => undefined,
      listRuns: async () => [],
      listMessages: async () => [],
    },
  };
}
