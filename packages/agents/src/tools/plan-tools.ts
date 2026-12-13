import { z } from "zod/v4";
import { budgetPlanSchema, completeness, intakeProfileSchema, mergeIntake, validateBudgetPlan, type IntakeProfile } from "@bo/shared";
import { runIntakeStep } from "../agents/intake";
import { runPlanner } from "../agents/planner";
import { runReviewer } from "../agents/reviewer";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { sanitizeUntrusted } from "../guard";
import { reserveTool } from "./limits";

function fail(error: string, errors?: string[]) {
  return { ok: false as const, error, errors: errors ?? [error] };
}

function cleanProfile(profile: IntakeProfile): IntakeProfile {
  if (!profile.notes) return profile;
  return { ...profile, notes: sanitizeUntrusted(profile.notes, 500).text };
}

export function getIntakeTool(ctx: AgentContext) {
  return {
    description: "Read the signed-in person's intake profile and which answers are still missing.",
    inputSchema: z.object({}),
    execute: async () => {
      const blocked = await reserveTool(ctx, "get_intake_profile");
      if (blocked) return blocked;
      try {
        const stored = await ctx.db.getIntake();
        const data = cleanProfile(stored?.data ?? {});
        return { ok: true as const, data: { status: stored?.status ?? "draft", profile: data, ...completeness(data) } };
      } catch {
        return fail("The intake could not be read.");
      }
    },
  };
}

export function saveIntakeTool(ctx: AgentContext) {
  return {
    description: "Merge validated intake answers for this person. Amounts are integer cents.",
    inputSchema: z.object({
      profile: z.record(z.string(), z.unknown()).describe("Partial intake answers to merge into the saved profile"),
    }),
    execute: async (input: { profile: Record<string, unknown> }) => {
      const blocked = await reserveTool(ctx, "save_intake_answers");
      if (blocked) return blocked;
      const parsed = intakeProfileSchema.safeParse(input.profile);
      if (!parsed.success) return fail("Those answers are not valid intake fields.");
      if (parsed.data.incomeSources?.some((source) => source.label && /^\d+$/.test(source.label.trim()))) {
        return fail("An income name cannot be only a number. Ask for the name again.");
      }
      try {
        const current = await ctx.db.getIntake();
        const merged = cleanProfile(mergeIntake(current?.data ?? {}, parsed.data));
        const ready = completeness(merged);
        const saved = await ctx.db.saveIntake(merged, ready.complete ? "complete" : "draft");
        return { ok: true as const, data: { id: saved.id, status: saved.status, profile: saved.data, ...ready } };
      } catch {
        return fail("The intake could not be saved.");
      }
    },
  };
}

export function intakeStepTool(ctx: AgentContext) {
  return {
    description: "Decide the next structured questions. Does not guess amounts. Pass the questions to ask_user.",
    inputSchema: z.object({}),
    execute: async () => {
      const blocked = await reserveTool(ctx, "run_intake_step");
      if (blocked) return blocked;
      try {
        const stored = await ctx.db.getIntake();
        const profile = cleanProfile(stored?.data ?? {});
        const ready = completeness(profile);
        const questions = await runIntakeStep(ctx, profile);
        return { ok: true as const, data: { ...ready, questions } };
      } catch {
        return fail("The next question could not be chosen.");
      }
    },
  };
}

export function draftBudgetPlanTool(ctx: AgentContext) {
  return {
    description: "Draft a budget from the saved intake. Amounts come from the deterministic planner. An invalid plan is returned as errors, never as a final plan.",
    inputSchema: z.object({}),
    execute: async () => {
      const blocked = await reserveTool(ctx, "draft_budget_plan");
      if (blocked) return blocked;
      try {
        const stored = await ctx.db.getIntake();
        if (!stored) return fail("Save an intake before drafting a budget.");
        const profile = stored.data;
        let errors: string[] = [];
        for (let attempt = 0; attempt <= agentLimits.maxRepairAttempts; attempt += 1) {
          const drafted = await runPlanner(ctx, profile, errors);
          if (!drafted.ok) return fail(drafted.errors.join(" "), drafted.errors);
          const check = validateBudgetPlan(drafted.plan, profile);
          if (check.ok) {
            return { ok: true as const, data: { plan: drafted.plan, warnings: check.warnings } };
          }
          errors = check.errors;
        }
        return fail(errors.join(" "), errors);
      } catch {
        return fail("The budget could not be drafted.");
      }
    },
  };
}

export function reviewBudgetPlanTool(ctx: AgentContext) {
  return {
    description: "Critique a drafted plan. Advisory only. The deterministic validator remains the authority.",
    inputSchema: z.object({
      plan: z.record(z.string(), z.unknown()).describe("Budget plan to critique"),
    }),
    execute: async (input: { plan: Record<string, unknown> }) => {
      const blocked = await reserveTool(ctx, "review_budget_plan");
      if (blocked) return blocked;
      try {
        const stored = await ctx.db.getIntake();
        if (!stored) return fail("There is no intake to review against.");
        const parsed = budgetPlanSchema.safeParse(input.plan);
        if (!parsed.success) return fail("That plan does not match the budget schema.");
        const check = validateBudgetPlan(parsed.data, stored.data);
        const review = await runReviewer(ctx, parsed.data, check);
        return { ok: true as const, data: review };
      } catch {
        return fail("The plan could not be reviewed.");
      }
    },
  };
}

export function proposeBudgetPlanTool(ctx: AgentContext) {
  return {
    description: "Create a pending create_budget proposal. This does not write the budget. A person must approve it.",
    inputSchema: z.object({
      plan: z.record(z.string(), z.unknown()).describe("Validated budget plan"),
      reasoning: z.string().trim().min(1).max(2000).describe("Why this plan was proposed"),
    }),
    execute: async (input: { plan: Record<string, unknown>; reasoning: string }) => {
      const blocked = await reserveTool(ctx, "propose_budget_plan");
      if (blocked) return blocked;
      try {
        const stored = await ctx.db.getIntake();
        if (!stored) return fail("not found");
        const parsed = budgetPlanSchema.safeParse(input.plan);
        if (!parsed.success) return fail("That plan does not match the budget schema.");
        const check = validateBudgetPlan(parsed.data, stored.data);
        if (!check.ok) return fail(check.errors.join(" "), check.errors);
        const proposal = await ctx.db.insertPlanProposal({ after: parsed.data, reasoning: input.reasoning });
        if (ctx.run) ctx.run.proposals += 1;
        await ctx.db.recordAgentAudit("action_proposals", proposal.id, { lines: parsed.data.lines.length }, "propose_budget_plan");
        return {
          ok: true as const,
          data: {
            proposalId: proposal.id,
            status: "pending" as const,
            kind: "create_budget" as const,
            plan: parsed.data,
            warnings: check.warnings,
          },
        };
      } catch {
        return fail("The proposal could not be saved.");
      }
    },
  };
}
