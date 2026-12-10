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
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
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
  categorySource: z.enum(["import", "user"]).nullable().default(null),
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

export type BudgetInput = z.infer<typeof budgetInputSchema>;
export type BudgetLineInput = z.infer<typeof budgetLineInputSchema>;
export type TransactionInput = z.infer<typeof transactionInputSchema>;
export type CsvRowInput = z.infer<typeof csvRowInputSchema>;
export type ImportError = z.infer<typeof importErrorSchema>;
export type ImportResult = z.infer<typeof importResultSchema>;

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };
