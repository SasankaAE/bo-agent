import { z } from "zod/v4";
import { completeness, type AskUserInput, type IntakeProfile } from "@bo/shared";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { asData, sanitizeUntrusted } from "../guard";
import { intakeSystemPrompt } from "../prompts/intake";

const copySchema = z.object({
  prompt: z.string().trim().min(1).max(200),
});

export function nextIntakeQuestions(profile: IntakeProfile): AskUserInput | null {
  const missing = completeness(profile).missing;
  if (missing.length === 0) return null;
  if (missing.includes("currency")) {
    return {
      questions: [
        {
          id: "currency",
          prompt: "Which currency should this budget use?",
          type: "single",
          options: ["USD", "EUR", "GBP", "INR"],
        },
      ],
    };
  }
  if (missing.includes("period")) {
    return {
      questions: [
        {
          id: "period",
          prompt: "What period should this budget cover?",
          type: "single",
          options: ["monthly", "weekly", "custom"],
        },
      ],
    };
  }
  if (missing.includes("periodStart") || missing.includes("periodEnd")) {
    return {
      questions: [
        { id: "periodStart", prompt: "When does this custom period start?", type: "date" },
        { id: "periodEnd", prompt: "When does this custom period end?", type: "date" },
      ],
    };
  }
  if (missing.includes("incomeSources")) {
    return {
      questions: [
        { id: "incomeLabel", prompt: "What should we call this income?", type: "text" },
        { id: "incomeAmount", prompt: "How much arrives each time?", type: "currency", min: 0, max: 1_000_000_000_000 },
        {
          id: "incomeFrequency",
          prompt: "How often does that amount arrive?",
          type: "single",
          options: ["weekly", "biweekly", "semimonthly", "monthly", "annual", "once"],
        },
      ],
    };
  }
  if (missing.includes("fixedExpenses")) {
    const started = profile.fixedExpenses?.some(
      (expense) => !expense.label || expense.amount === undefined || !expense.frequency || !expense.category,
    );
    if (started) {
      return {
        questions: [
          { id: "expenseLabel", prompt: "What should we call this fixed cost?", type: "text" },
          { id: "expenseAmount", prompt: "How much is that cost each time?", type: "currency", min: 0, max: 1_000_000_000_000 },
          {
            id: "expenseFrequency",
            prompt: "How often is it paid?",
            type: "single",
            options: ["weekly", "biweekly", "semimonthly", "monthly", "annual", "once"],
          },
          {
            id: "expenseCategory",
            prompt: "Which category should cover it?",
            type: "single",
            options: ["Housing", "Food", "Transport", "Utilities", "Health", "Insurance", "Entertainment", "Personal", "Other"],
          },
        ],
      };
    }
    return {
      questions: [
        {
          id: "fixedExpenses",
          prompt: "Do you have fixed costs such as rent?",
          type: "single",
          options: ["None", "I will list them next"],
        },
      ],
    };
  }
  if (missing.includes("savings")) {
    return {
      questions: [
        {
          id: "savingsTargetPct",
          prompt: "What percent of income should go to savings?",
          type: "single",
          options: ["0", "10", "20"],
        },
      ],
    };
  }
  if (missing.includes("intakeConfirmed")) {
    return {
      questions: [
        {
          id: "intakeConfirmed",
          prompt: "Confirm this intake before a plan is drafted?",
          type: "single",
          options: ["Confirm", "Edit"],
        },
      ],
    };
  }
  return null;
}

export async function runIntakeStep(ctx: AgentContext, profile: IntakeProfile): Promise<AskUserInput | null> {
  const questions = nextIntakeQuestions(profile);
  if (!questions || !ctx.completeObject) return questions;
  try {
    const raw = await ctx.completeObject({
      name: "intake_question",
      system: intakeSystemPrompt(),
      prompt: asData(sanitizeUntrusted(JSON.stringify({ missing: completeness(profile).missing, notes: profile.notes ?? "" }), agentLimits.promptTextLimit).text),
      schema: copySchema,
      maxOutputTokens: agentLimits.specialistOutputTokens,
    });
    const parsed = copySchema.safeParse(raw);
    if (!parsed.success) return questions;
    const [first, ...rest] = questions.questions;
    if (!first) return questions;
    return { questions: [{ ...first, prompt: parsed.data.prompt }, ...rest] };
  } catch {
    return questions;
  }
}
