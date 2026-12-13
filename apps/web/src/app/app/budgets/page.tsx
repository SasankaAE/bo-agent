import Link from "next/link";
import { canInvite, fromCents } from "@bo/shared";
import { deleteBudget } from "@/actions/finance";
import { guardTenantPage } from "@/actions/tenant";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CreateBudgetForm } from "@/components/create-budget-form";
import { SecondaryPage } from "@/components/shell/secondary-page";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";

export default async function BudgetsPage() {
  const context = await guardTenantPage();
  const supabase = await createClient();
  const { data: budgets } = await supabase
    .from("budgets")
    .select("id, name, period_start, period_end, currency")
    .eq("tenant_id", context.tenantId)
    .order("period_start", { ascending: false });
  const ids = (budgets ?? []).map((budget) => budget.id);
  const { data: lines } =
    ids.length === 0
      ? { data: [] }
      : await supabase.from("budget_lines").select("budget_id, amount_cents").in("budget_id", ids);

  return (
    <SecondaryPage title="Budgets" description="Create budgets manually or let chat draft one for you.">
      <Card>
        <h2 className="mb-4 text-lg font-medium">New budget</h2>
        <CreateBudgetForm />
      </Card>
      <ul className="space-y-3">
        {(budgets ?? []).map((budget) => {
          const total = (lines ?? [])
            .filter((line) => line.budget_id === budget.id)
            .reduce((sum, line) => sum + line.amount_cents, 0);
          return (
            <li key={budget.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
              <div>
                <Link className="font-medium text-primary" href={`/app/budgets/${budget.id}`}>
                  {budget.name}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {budget.period_start} to {budget.period_end} · {budget.currency} · {fromCents(total)}
                </p>
              </div>
              {canInvite(context.role) ? (
                <ConfirmDialog
                  title={`Delete ${budget.name}?`}
                  description="This removes the budget and its lines. Transactions stay."
                  confirmLabel="Delete budget"
                  action={deleteBudget}
                  hidden={{ id: budget.id }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </SecondaryPage>
  );
}
