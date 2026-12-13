"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setActiveBudget } from "@/actions/panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import type { BudgetOption } from "@/lib/panel/budget-snapshot";

export function BudgetSelector({ budgets, selectedBudgetId }: { budgets: BudgetOption[]; selectedBudgetId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Select
      value={selectedBudgetId}
      disabled={pending}
      onValueChange={(value) => {
        startTransition(() => {
          void setActiveBudget(value).then((result) => {
            if (!result.ok) {
              toast.error(result.error.message);
              return;
            }
            router.refresh();
          });
        });
      }}
    >
      <SelectTrigger className="h-10 w-full min-w-0" aria-label="Active budget">
        <SelectValue placeholder="Select budget" />
      </SelectTrigger>
      <SelectContent>
        {budgets.map((budget) => (
          <SelectItem key={budget.id} value={budget.id}>
            {budget.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}