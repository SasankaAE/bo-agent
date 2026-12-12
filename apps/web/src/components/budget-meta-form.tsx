"use client";

import { useActionState, useEffect } from "react";
import { updateBudget } from "@/actions/finance";
import { notify } from "@/components/toast";
import { actionFailure, actionMessage } from "@bo/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const idle = actionFailure("");

export function BudgetMetaForm({
  budget,
}: {
  budget: { id: string; name: string; periodStart: string; periodEnd: string; currency: string };
}) {
  const [state, action, pending] = useActionState(updateBudget, idle);

  useEffect(() => {
    if (!state.ok && state.error.message) notify(actionMessage(state.error), "error");
    if (state.ok) notify("Budget saved.", "ok");
  }, [state]);

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={budget.id} />
      <label className="space-y-2 text-sm sm:col-span-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" defaultValue={budget.name} required />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="periodStart">Start</Label>
        <Input id="periodStart" name="periodStart" type="date" defaultValue={budget.periodStart} required />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="periodEnd">End</Label>
        <Input id="periodEnd" name="periodEnd" type="date" defaultValue={budget.periodEnd} required />
      </label>
      <label className="space-y-2 text-sm">
        <Label htmlFor="currency">Currency</Label>
        <Input
          id="currency"
          name="currency"
          defaultValue={budget.currency}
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
          {pending ? "Saving" : "Save budget"}
        </Button>
      </div>
    </form>
  );
}
