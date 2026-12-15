import { intakeProfileSchema, toCents, type IntakeProfile } from "@bo/shared";

const frequencies = ["weekly", "biweekly", "semimonthly", "monthly", "annual", "once"] as const;
type Frequency = (typeof frequencies)[number];

const frequencyWords: Record<string, Frequency> = {
  weekly: "weekly",
  week: "weekly",
  biweekly: "biweekly",
  "bi-weekly": "biweekly",
  "every two weeks": "biweekly",
  semimonthly: "semimonthly",
  "semi-monthly": "semimonthly",
  "twice a month": "semimonthly",
  monthly: "monthly",
  month: "monthly",
  "every month": "monthly",
  "each month": "monthly",
  "per month": "monthly",
  annual: "annual",
  yearly: "annual",
  year: "annual",
  once: "once",
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function money(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    const cents = Math.round(value * 100);
    return Number.isSafeInteger(cents) ? cents : undefined;
  }
  if (typeof value === "string") {
    const cents = toCents(value);
    return cents === null ? undefined : cents;
  }
  return undefined;
}

function frequency(value: unknown): Frequency | undefined {
  const raw = text(value)?.toLowerCase();
  if (!raw) return undefined;
  return frequencyWords[raw];
}

function period(value: unknown): IntakeProfile["period"] | undefined {
  const raw = text(value)?.toLowerCase();
  if (raw === "monthly" || raw === "month") return "monthly";
  if (raw === "weekly" || raw === "week") return "weekly";
  if (raw === "custom") return "custom";
  return undefined;
}

const currencyWords: Record<string, string> = {
  usd: "USD",
  dollar: "USD",
  dollars: "USD",
  eur: "EUR",
  euro: "EUR",
  euros: "EUR",
  gbp: "GBP",
  pound: "GBP",
  pounds: "GBP",
  inr: "INR",
  rupee: "INR",
  rupees: "INR",
};

function currency(value: unknown): string | undefined {
  const raw = text(value)?.toLowerCase().replace(/[^a-z]/g, "");
  if (!raw) return undefined;
  if (currencyWords[raw]) return currencyWords[raw];
  return /^[a-z]{3}$/.test(raw) ? raw.toUpperCase() : undefined;
}

function explain(path: string): string {
  if (path.includes("currency")) return "Which currency should this budget use? Choose USD, EUR, GBP, or INR.";
  if (path.includes("frequency")) return "How often does that amount arrive? Weekly, every two weeks, twice a month, monthly, yearly, or once.";
  if (path.includes("period")) return "Should this budget cover a month, a week, or a custom range?";
  if (path.includes("fixed") || path.includes("expense")) return "Name one fixed cost, such as rent, and say how much it is.";
  if (path.includes("income") || path.includes("amount") || path.includes("label")) {
    return "Give this income a name, such as Salary, and an amount such as 4500.";
  }
  return "I could not use that answer. Please try the last question again.";
}

/** Accepts a real intake profile or the flat ids from the ask_user form. */
export function profileFromAnswers(input: Record<string, unknown>): { ok: true; profile: IntakeProfile } | { ok: false; error: string } {
  const raw: Record<string, unknown> = { ...input };
  const label = text(raw.incomeLabel);
  const incomeAmountRaw = raw.incomeAmount;
  const amount = money(incomeAmountRaw);
  const incomeFrequencyText = text(raw.incomeFrequency);
  const incomeFrequency = frequency(raw.incomeFrequency);
  delete raw.incomeLabel;
  delete raw.incomeAmount;
  delete raw.incomeFrequency;
  if (label && /^\d+$/.test(label)) return { ok: false, error: "An income name cannot be only a number. What should we call it, such as Salary?" };
  if (incomeAmountRaw !== undefined && amount === undefined) return { ok: false, error: explain("amount") };
  if (incomeFrequencyText && !incomeFrequency) return { ok: false, error: explain("frequency") };
  if (label || amount !== undefined || incomeFrequency) {
    raw.incomeSources = [{ label, amount, frequency: incomeFrequency }].map((source) =>
      Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined)),
    );
  }

  const expenseLabel = text(raw.expenseLabel);
  const expenseAmountRaw = raw.expenseAmount;
  const expenseAmount = money(expenseAmountRaw);
  const expenseFrequencyText = text(raw.expenseFrequency);
  const expenseFrequency = frequency(raw.expenseFrequency);
  const expenseCategory = text(raw.expenseCategory);
  delete raw.expenseLabel;
  delete raw.expenseAmount;
  delete raw.expenseFrequency;
  delete raw.expenseCategory;
  if (expenseAmountRaw !== undefined && expenseAmount === undefined) return { ok: false, error: explain("expense") };
  if (expenseFrequencyText && !expenseFrequency) return { ok: false, error: explain("frequency") };
  if (expenseLabel || expenseAmount !== undefined || expenseCategory || expenseFrequency) {
    if (!expenseLabel || expenseAmount === undefined || !expenseFrequency || !expenseCategory) {
      return { ok: false, error: "Name one fixed cost, say how much it is, how often it is paid, and which category it belongs to." };
    }
    raw.fixedExpenses = [{ label: expenseLabel, amount: expenseAmount, frequency: expenseFrequency, category: expenseCategory }];
  }

  const fixed = raw.fixedExpenses;
  if (typeof fixed === "string") {
    if (fixed === "None") raw.fixedExpenses = [];
    else if (fixed === "I will list them next") raw.fixedExpenses = [{}];
    else return { ok: false, error: explain("fixed") };
  }

  const savings = raw.savingsTargetPct;
  delete raw.savingsTargetPct;
  if (savings === "0" || savings === "10" || savings === "20" || savings === 0 || savings === 10 || savings === 20) {
    const current = raw.constraints && typeof raw.constraints === "object" ? (raw.constraints as Record<string, unknown>) : {};
    raw.constraints = { ...current, savingsTargetPct: Number(savings) };
  } else if (savings !== undefined) {
    return { ok: false, error: "What percent should go to savings? Choose 0, 10, or 20." };
  }

  const confirmed = raw.intakeConfirmed;
  if (confirmed === "Confirm") raw.intakeConfirmed = true;
  if (confirmed === "Edit") raw.intakeConfirmed = false;

  if (raw.currency !== undefined) {
    const code = currency(raw.currency);
    if (!code) return { ok: false, error: explain("currency") };
    raw.currency = code;
  }
  if (raw.period !== undefined) {
    const next = period(raw.period);
    if (!next) return { ok: false, error: explain("period") };
    raw.period = next;
  }
  if (Array.isArray(raw.incomeSources)) {
    const sources: Record<string, unknown>[] = [];
    for (const item of raw.incomeSources) {
      if (!item || typeof item !== "object") return { ok: false, error: explain("income") };
      const source = { ...(item as Record<string, unknown>) };
      if (source.amount !== undefined) {
        const cents = money(source.amount);
        if (cents === undefined) return { ok: false, error: explain("amount") };
        source.amount = cents;
      }
      if (source.frequency !== undefined) {
        const nextFrequency = frequency(source.frequency);
        if (!nextFrequency) return { ok: false, error: explain("frequency") };
        source.frequency = nextFrequency;
      }
      sources.push(source);
    }
    raw.incomeSources = sources;
  }
  if (Array.isArray(raw.fixedExpenses)) {
    const expenses: Record<string, unknown>[] = [];
    for (const item of raw.fixedExpenses) {
      if (!item || typeof item !== "object") return { ok: false, error: explain("fixed") };
      const expense = { ...(item as Record<string, unknown>) };
      if (expense.amount !== undefined) {
        const cents = money(expense.amount);
        if (cents === undefined) return { ok: false, error: explain("expense") };
        expense.amount = cents;
      }
      if (expense.frequency !== undefined) {
        const nextFrequency = frequency(expense.frequency);
        if (!nextFrequency) return { ok: false, error: explain("frequency") };
        expense.frequency = nextFrequency;
      }
      expenses.push(expense);
    }
    raw.fixedExpenses = expenses;
  }

  const parsed = intakeProfileSchema.safeParse(raw);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".") ?? "";
    return { ok: false, error: explain(path) };
  }
  return { ok: true, profile: parsed.data };
}
