import { z } from "zod/v4";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { guardOutput } from "../guard";
import { analystSystemPrompt } from "../prompts/analyst";
import { budgetStatusTool, forecastTool, proposeBudgetChangeTool, reallocationTool } from "../tools/finance-tools";

const summarySchema = z.object({
  summary: z.string().max(800),
  findings: z.array(
    z.object({
      category: z.string().max(80),
      issue: z.string().max(200),
      severity: z.enum(["low", "medium", "high"]),
    }),
  ).max(12),
});

export async function runAnalyst(ctx: AgentContext, input: { budgetId: string; start: string; end: string }) {
  const status = await budgetStatusTool(ctx).execute({ budgetId: input.budgetId, start: input.start, end: input.end });
  const forecast = await forecastTool(ctx).execute({ start: input.start, end: input.end });
  const suggestions = await reallocationTool(ctx).execute(input);
  if (!status.ok || !forecast.ok || !suggestions.ok) {
    return { ok: false as const, error: "The analysis could not read the budget." };
  }

  const proposalIds: string[] = [];
  const propose = proposeBudgetChangeTool(ctx);
  for (const move of suggestions.data.suggestions.slice(0, agentLimits.maxProposalsPerRun)) {
    const proposed = await propose.execute({
      budgetId: input.budgetId,
      fromCategory: move.from,
      toCategory: move.to,
      amountCents: move.amount,
      reason: move.reason.slice(0, 200),
    });
    if (proposed.ok) proposalIds.push(proposed.data.proposalId);
  }

  const fallback = status.data.categories.map((row) => row.display).join(" ");
  let summary = fallback.slice(0, 800);
  let findings: { category: string; issue: string; severity: "low" | "medium" | "high" }[] = status.data.categories
    .filter((row) => row.status !== "under")
    .map((row) => ({ category: row.category, issue: row.display, severity: row.status === "over" ? "high" as const : "medium" as const }));

  if (ctx.completeObject) {
    const raw = await ctx.completeObject({
      name: "budget_analysis",
      system: analystSystemPrompt(),
      prompt: JSON.stringify({ status: status.data, forecast: forecast.data, suggestions: suggestions.data.suggestions, proposalIds }),
      schema: summarySchema,
    });
    const parsed = summarySchema.safeParse(raw);
    if (parsed.success) {
      summary = parsed.data.summary;
      findings = parsed.data.findings;
    }
  }

  summary = guardOutput(summary, proposalIds.length);
  const run = await ctx.db.insertRun({
    kind: "analyst",
    summary,
    inputTokens: 0,
    outputTokens: 0,
  });
  return { ok: true as const, data: { summary, findings, proposalIds, runId: run.id } };
}
