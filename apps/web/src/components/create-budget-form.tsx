"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { actionFailure } from "@bo/shared";
import { createBudget } from "@/actions/finance";
import { notify } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const idle = actionFailure("");

export function CreateBudgetForm() {
  const [state, action, pending] = useActionState(createBudget, idle);
  const router = useRouter();

  useEffect(() => {
    if (!state.ok && state.error.message) notify(state.error.message, "error");
    if (state.ok) {
      notify("Budget created.", "ok");
      router.push(`/app/budgets/${state.data.id}`);
    }
  }, [router, state]);

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-2 text-sm sm:col-span-2">
        <Label htmlFor="budget-name">Name</Label>
        <Input id="budget-name" name="name" required maxLength={80} />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="period-start">Start</Label>
        <Input id="period-start" name="periodStart" type="date" required />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="period-end">End</Label>
        <Input id="period-end" name="periodEnd" type="date" required />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="budget-currency">Currency</Label>
        <Input
          id="budget-currency"
          name="currency"
          defaultValue="USD"
          minLength={3}
          maxLength={3}
          pattern="[A-Za-z]{3}"
          title="Any 3-letter currency code"
          required
        />
        <span className="text-muted-foreground">Any 3-letter code. There is no currency list.</span>
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Creating" : "Create budget"}
        </Button>
      </div>
    </form>
  );
}
