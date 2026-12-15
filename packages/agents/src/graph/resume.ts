import { z } from "zod";
import { askUserInputSchema, askUserResultSchema, type AskUserInput, type IntakeProfile } from "@bo/shared";
import { nextIntakeQuestions } from "../agents/intake";
import { profileFromAnswers } from "../intake-answers";

export const confirmResumeSchema = z.object({
  confirmed: z.boolean(),
  edits: z.record(z.string(), z.unknown()).optional(),
});

export const decisionResumeSchema = z.object({
  decision: z.enum(["approve", "reject", "edit", "expired"]),
  reason: z.string().trim().max(500).optional(),
  edits: z
    .array(
      z.object({
        category: z.string().trim().min(1).max(80),
        amount: z.number().int().nonnegative(),
      }),
    )
    .max(40)
    .optional(),
});

export type DecisionResume = z.infer<typeof decisionResumeSchema>;

export function questionsFor(profile: IntakeProfile): AskUserInput | null {
  const questions = nextIntakeQuestions(profile);
  if (!questions) return null;
  if (questions.questions.some((question) => question.id === "intakeConfirmed")) return null;
  return questions;
}

export function answersToProfile(result: z.infer<typeof askUserResultSchema>): { ok: true; profile: IntakeProfile } | { ok: false; error: string } {
  const raw: Record<string, unknown> = {};
  for (const answer of result.answers) raw[answer.id] = answer.value;
  return profileFromAnswers(raw);
}

export function resumeFromAskUser(interruptType: string, output: unknown): unknown {
  if (interruptType !== "confirm_intake") return output;
  const parsed = askUserResultSchema.safeParse(output);
  if (!parsed.success) return output;
  const answer = parsed.data.answers.find((item) => item.id === "confirm");
  return { confirmed: answer?.value === "Confirm" };
}

export function confirmQuestion(summary: string): AskUserInput {
  const parsed = askUserInputSchema.parse({
    questions: [
      {
        id: "confirm",
        prompt: summary.slice(0, 200),
        type: "single",
        options: ["Confirm", "Edit"],
      },
    ],
  });
  return parsed;
}
