import { z } from "zod/v4";
import type { BudgetPlan, PlanCheck } from "@bo/shared";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { asData, sanitizeUntrusted } from "../guard";
import { reviewerSystemPrompt } from "../prompts/reviewer";

const reviewSchema = z.object({
  approve: z.boolean(),
  issues: z.array(z.string().max(240)).max(8),
  suggestions: z.array(z.string().max(240)).max(8),
});

export type ReviewResult = { approve: boolean; issues: string[]; suggestions: string[] };

export async function runReviewer(ctx: AgentContext, plan: BudgetPlan, check: PlanCheck): Promise<ReviewResult> {
  const base: ReviewResult = {
    approve: check.ok,
    issues: check.errors,
    suggestions: check.warnings,
  };
  if (!ctx.completeObject) return base;
  try {
    const raw = await ctx.completeObject({
      name: "budget_review",
      system: reviewerSystemPrompt(),
      prompt: asData(
        sanitizeUntrusted(JSON.stringify({ plan, validator: check }), 4000).text,
      ),
      schema: reviewSchema,
      maxOutputTokens: agentLimits.specialistOutputTokens,
    });
    const parsed = reviewSchema.safeParse(raw);
    if (!parsed.success) return base;
    return {
      approve: check.ok && parsed.data.approve,
      issues: [...check.errors, ...parsed.data.issues].slice(0, 8),
      suggestions: [...check.warnings, ...parsed.data.suggestions].slice(0, 8),
    };
  } catch {
    return base;
  }
}
