"use client";

import { useOptimistic, useState, useTransition } from "react";
import { fromCents, toCents } from "@bo/shared";
import { deleteBudgetLine, saveBudgetLine } from "@/actions/finance";
import { notify } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Line = { id: string; category: string; amountCents: number; locked: boolean };

function parseBudgetAmount(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "0" || trimmed === "0.00") return 0;
  const cents = toCents(trimmed);
  if (cents === null || cents < 0) return null;
  return cents;
}

export function BudgetEditor({ budgetId, lines }: { budgetId: string; lines: Line[] }) {
  const [optimistic, apply] = useOptimistic(lines, (current: Line[], next: Line[]) => next);
  const [pending, startTransition] = useTransition();
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const total = optimistic.reduce((sum, line) => sum + line.amountCents, 0);

  function report(result: { ok: true } | { ok: false; error: { message: string } }) {
    notify(result.ok ? "Budget saved." : result.error.message, result.ok ? "ok" : "error");
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Total budgeted <span className="text-foreground">{fromCents(total)}</span>
      </p>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Budget lines</caption>
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2">Category</th>
            <th>Amount</th>
            <th>Locked</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {optimistic.map((line) => (
            <tr key={line.id} className="border-b border-border">
              <td className="py-2">{line.category}</td>
              <td>
                <label className="sr-only" htmlFor={`amount-${line.id}`}>
                  Amount for {line.category}
                </label>
                <Input
                  id={`amount-${line.id}`}
                  defaultValue={fromCents(line.amountCents)}
                  className="max-w-32"
                  onBlur={(event) => {
                    const cents = parseBudgetAmount(event.target.value);
                    if (cents === null) {
                      notify("Enter a zero or positive amount.", "error");
                      return;
                    }
                    startTransition(async () => {
                      apply(optimistic.map((item) => (item.id === line.id ? { ...item, amountCents: cents } : item)));
                      report(await saveBudgetLine({ ...line, budgetId, amountCents: cents }));
                    });
                  }}
                />
              </td>
              <td>
                <input
                  aria-label={`Lock ${line.category}`}
                  type="checkbox"
                  checked={line.locked}
                  onChange={(event) => {
                    const locked = event.target.checked;
                    startTransition(async () => {
                      apply(optimistic.map((item) => (item.id === line.id ? { ...item, locked } : item)));
                      report(await saveBudgetLine({ ...line, budgetId, locked }));
                    });
                  }}
                />
              </td>
              <td>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    startTransition(async () => {
                      apply(optimistic.filter((item) => item.id !== line.id));
                      report(await deleteBudgetLine({ id: line.id, budgetId }));
                    });
                  }}
                >
                  Remove
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const cents = parseBudgetAmount(amount);
          if (!category.trim() || cents === null || cents < 0) {
            notify("Enter a category and a positive amount.", "error");
            return;
          }
          startTransition(async () => {
            const result = await saveBudgetLine({
              budgetId,
              category: category.trim(),
              amountCents: cents,
              locked: false,
            });
            report(result);
            if (result.ok) {
              setCategory("");
              setAmount("");
            }
          });
        }}
      >
        <label className="text-sm">
          Category
          <Input value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1" />
        </label>
        <label className="text-sm">
          Amount
          <Input value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1" />
        </label>
        <Button type="submit" disabled={pending}>
          Add line
        </Button>
      </form>
    </div>
  );
}
