import { z } from "zod/v4";
import { buildBudgetPlan, validateBudgetPlan, type BudgetPlan, type IntakeProfile } from "@bo/shared";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { asData, sanitizeUntrusted } from "../guard";
import { plannerSystemPrompt } from "../prompts/planner";

const copySchema = z.object({
  rationales: z.array(z.object({ category: z.string(), rationale: z.string().min(1).max(240) })).max(60),
  assumptions: z.array(z.string().min(1).max(240)).max(12),
  warnings: z.array(z.string().min(1).max(240)).max(12),
});

export type PlannerResult = { ok: true; plan: BudgetPlan } | { ok: false; errors: string[] };

function withCopy(plan: BudgetPlan, raw: unknown): BudgetPlan {
  const parsed = copySchema.safeParse(raw);
  if (!parsed.success) return plan;
  const rationales = new Map(parsed.data.rationales.map((item) => [item.category, item.rationale]));
  return {
    ...plan,
    lines: plan.lines.map((line) => ({ ...line, rationale: rationales.get(line.category) ?? line.rationale })),
    assumptions: parsed.data.assumptions.length > 0 ? parsed.data.assumptions : plan.assumptions,
    warnings: [...plan.warnings, ...parsed.data.warnings.filter((warning) => !plan.warnings.includes(warning))].slice(0, 12),
  };
}

export async function runPlanner(ctx: AgentContext, profile: IntakeProfile, errors: string[] = []): Promise<PlannerResult> {
  const built = buildBudgetPlan(profile, ctx.today);
  if (!built.ok) return { ok: false, errors: built.errors };
  if (!ctx.completeObject) return { ok: true, plan: built.plan };

  const plan = built.plan;
  for (let attempt = 0; attempt <= agentLimits.maxRepairAttempts; attempt += 1) {
    try {
      const raw = await ctx.completeObject({
        name: "budget_plan_copy",
        system: plannerSystemPrompt(),
        prompt: asData(
          sanitizeUntrusted(
            JSON.stringify({
              amounts: plan.lines.map((line) => ({ category: line.category, amount: line.amount })),
              savingsGoal: plan.savingsGoal,
              errors,
              notes: profile.notes ?? "",
            }),
            4000,
          ).text,
        ),
        schema: copySchema,
        maxOutputTokens: agentLimits.specialistOutputTokens,
      });
      const next = withCopy(plan, raw);
      const check = validateBudgetPlan(next, profile);
      if (check.ok) return { ok: true, plan: next };
      errors = check.errors;
    } catch {
      return { ok: true, plan: built.plan };
    }
  }
  const fallback = validateBudgetPlan(built.plan, profile);
  return fallback.ok ? { ok: true, plan: built.plan } : { ok: false, errors: fallback.errors };
}
