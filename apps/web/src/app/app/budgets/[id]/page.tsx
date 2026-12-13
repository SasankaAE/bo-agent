import { notFound } from "next/navigation";
import { guardTenantPage } from "@/actions/tenant";
import { BudgetEditor } from "@/components/budget-editor";
import { SecondaryPage } from "@/components/shell/secondary-page";
import { BudgetMetaForm } from "@/components/budget-meta-form";
import { createClient } from "@/lib/supabase/server";

export default async function BudgetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await guardTenantPage();
  const { id } = await params;
  const supabase = await createClient();
  const { data: budget } = await supabase
    .from("budgets")
    .select("id, name, period_start, period_end, currency")
    .eq("id", id)
    .eq("tenant_id", context.tenantId)
    .maybeSingle();
  if (!budget) notFound();

  const { data: lines } = await supabase
    .from("budget_lines")
    .select("id, category, amount_cents, locked")
    .eq("budget_id", budget.id)
    .order("category");

  return (
    <SecondaryPage title={budget.name} description={`${budget.period_start} to ${budget.period_end} · ${budget.currency}`}>
      <div className="space-y-6">
      <BudgetMetaForm
        budget={{
          id: budget.id,
          name: budget.name,
          periodStart: budget.period_start,
          periodEnd: budget.period_end,
          currency: budget.currency,
        }}
      />
      <p className="text-sm text-muted-foreground">
        Changing an amount here is a direct edit. It is recorded in the audit log and does not go through the assistant.
      </p>
      <BudgetEditor
        budgetId={budget.id}
        lines={(lines ?? []).map((line) => ({
          id: line.id,
          category: line.category,
          amountCents: line.amount_cents,
          locked: line.locked,
        }))}
      />
      </div>
    </SecondaryPage>
  );
}
