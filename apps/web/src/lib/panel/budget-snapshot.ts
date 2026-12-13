import { cookies } from "next/headers";
import {
  computeVariance,
  forecastMonthEnd,
  monthlyTrend,
  spendByCategory,
  type CategoryVariance,
  type TrendPoint,
} from "@bo/shared";
import { createClient } from "@/lib/supabase/server";
import { BUDGET_COOKIE } from "./constants";

export type BudgetOption = {
  id: string;
  name: string;
  periodStart: string;
  periodEnd: string;
};

export type BudgetPanelSnapshot = {
  budgets: BudgetOption[];
  selectedBudgetId: string | null;
  periodStart: string;
  periodEnd: string;
  currency: string;
  budgeted: number;
  spent: number;
  remaining: number;
  forecast: number;
  variances: CategoryVariance[];
  trend: TrendPoint[];
  spend: { category: string; amountCents: number }[];
  pendingProposals: number;
  approvalLabel: string | null;
  hasTransactions: boolean;
};

export async function loadBudgetPanelSnapshot(tenantId: string): Promise<BudgetPanelSnapshot> {
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);
  const jar = await cookies();
  const preferred = jar.get(BUDGET_COOKIE)?.value;

  const [{ data: budgets }, { count: pendingProposals }] = await Promise.all([
    supabase
      .from("budgets")
      .select("id, name, period_start, period_end, currency")
      .eq("tenant_id", tenantId)
      .order("period_start", { ascending: false }),
    supabase
      .from("action_proposals")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("status", "pending"),
  ]);

  const options: BudgetOption[] = (budgets ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    periodStart: row.period_start,
    periodEnd: row.period_end,
  }));
  const selected = options.find((budget) => budget.id === preferred)?.id ?? options[0]?.id ?? null;
  const selectedRow = budgets?.find((row) => row.id === selected);
  const from = selectedRow?.period_start ?? today.slice(0, 8) + "01";
  const to = selectedRow?.period_end ?? today;
  const currency = selectedRow?.currency ?? "USD";

  if (!selected) {
    return {
      budgets: options,
      selectedBudgetId: null,
      periodStart: from,
      periodEnd: to,
      currency,
      budgeted: 0,
      spent: 0,
      remaining: 0,
      forecast: 0,
      variances: [],
      trend: [],
      spend: [],
      pendingProposals: pendingProposals ?? 0,
      approvalLabel: null,
      hasTransactions: false,
    };
  }

  const [{ data: lines }, { data: transactions }, { data: approval }] = await Promise.all([
    supabase.from("budget_lines").select("category, amount_cents, locked").eq("budget_id", selected),
    supabase
      .from("transactions")
      .select("occurred_on, amount_cents, category")
      .eq("tenant_id", tenantId)
      .gte("occurred_on", from)
      .lte("occurred_on", to),
    supabase
      .from("audit_log")
      .select("created_at, actor_id")
      .eq("tenant_id", tenantId)
      .eq("action", "apply_create_budget")
      .eq("entity_id", selected)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const ledger = (transactions ?? []).map((row) => ({
    occurredOn: row.occurred_on,
    amountCents: row.amount_cents,
    category: row.category,
  }));
  const variances = computeVariance(
    (lines ?? []).map((line) => ({ category: line.category, amountCents: line.amount_cents, locked: line.locked })),
    ledger,
  );
  const budgeted = variances.reduce((sum, row) => sum + row.budgeted, 0);
  const spent = variances.reduce((sum, row) => sum + row.actual, 0);
  const forecast = forecastMonthEnd(ledger, today, { start: from, end: to }).reduce(
    (sum, row) => sum + row.forecastCents,
    0,
  );

  let approvalLabel: string | null = null;
  if (approval?.actor_id) {
    const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", approval.actor_id).maybeSingle();
    approvalLabel = `Created by AI, approved by ${profile?.display_name ?? "a member"} on ${approval.created_at.slice(0, 10)}`;
  }

  return {
    budgets: options,
    selectedBudgetId: selected,
    periodStart: from,
    periodEnd: to,
    currency,
    budgeted,
    spent,
    remaining: budgeted - spent,
    forecast,
    variances,
    trend: monthlyTrend(ledger, 6, to),
    spend: spendByCategory(ledger, { start: from, end: to }),
    pendingProposals: pendingProposals ?? 0,
    approvalLabel,
    hasTransactions: ledger.length > 0,
  };
}