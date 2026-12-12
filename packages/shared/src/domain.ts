import { z } from "zod";

export const defaultCategories = [
  "Housing",
  "Food",
  "Transport",
  "Utilities",
  "Health",
  "Entertainment",
  "Shopping",
  "Savings",
  "Other",
] as const;

export type DefaultCategory = (typeof defaultCategories)[number];

const categorySchema = z.string().trim().min(1).max(80);

function isRealIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const isoDateSchema = z.string().refine(isRealIsoDate, "Enter a real date");
// Any 3-letter code. There is no allowlist and no numeric range.
const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code");
const centsSchema = z.number().int();

export const budgetInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    periodStart: isoDateSchema,
    periodEnd: isoDateSchema,
    currency: currencySchema.default("USD"),
  })
  .refine((value) => value.periodEnd >= value.periodStart, {
    message: "Period end is before the start",
    path: ["periodEnd"],
  });

export const budgetLineInputSchema = z.object({
  budgetId: z.string().uuid(),
  category: categorySchema,
  amountCents: centsSchema.min(0).max(1_000_000_000_000),
  locked: z.boolean().default(false),
});

export const transactionInputSchema = z.object({
  occurredOn: isoDateSchema,
  description: z.string().trim().min(1).max(200),
  amountCents: centsSchema.refine((value) => value !== 0, "Amount cannot be zero"),
  currency: currencySchema.default("USD"),
  category: categorySchema.nullable().default(null),
  categorySource: z.enum(["import", "user", "agent"]).nullable().default(null),
});

export const csvRowInputSchema = z.object({
  row: z.number().int().positive(),
  occurredOn: z.string().max(40),
  description: z.string().max(500),
  amount: z.string().max(40).optional(),
  debit: z.string().max(40).optional(),
  credit: z.string().max(40).optional(),
  category: z.string().max(80).optional(),
});

export const importErrorSchema = z.object({
  row: z.number().int().positive(),
  field: z.string().min(1).max(40),
  message: z.string().min(1).max(200),
});

export const importResultSchema = z.object({
  inserted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  errors: z.array(importErrorSchema),
});

export function budgetInputMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  const field = issue?.path[0];
  if (field === "name") return "Budget name must be between 1 and 80 characters.";
  if (field === "periodEnd" && issue?.message === "Period end is before the start") {
    return "The end date must be on or after the start date.";
  }
  if (field === "periodStart" || field === "periodEnd") return "Enter a real start and end date.";
  if (field === "currency") return "Use any 3-letter currency code, such as USD, EUR, or LKR.";
  return "Check the budget name and dates.";
}

export type BudgetInput = z.infer<typeof budgetInputSchema>;
export type BudgetLineInput = z.infer<typeof budgetLineInputSchema>;
export type TransactionInput = z.infer<typeof transactionInputSchema>;
export type CsvRowInput = z.infer<typeof csvRowInputSchema>;
export type ImportError = z.infer<typeof importErrorSchema>;
export type ImportResult = z.infer<typeof importResultSchema>;

export const actionErrorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "QUOTA_EXCEEDED",
  "RATE_LIMITED",
  "PROVIDER_ERROR",
  "INTERNAL",
] as const;

export type ActionErrorCode = (typeof actionErrorCodes)[number];

export type ActionError = {
  code: ActionErrorCode;
  message: string;
};

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionError };

export function actionFailure(message: string, code: ActionErrorCode = "VALIDATION"): ActionResult<never> {
  return { ok: false, error: { code, message } };
}

export function actionMessage(error: ActionError): string {
  return error.message;
}
