"use client";

import { useState, useTransition } from "react";
import { defaultCategories, fromCents } from "@bo/shared";
import { setTransactionCategory } from "@/actions/finance";
import { notify } from "@/components/toast";
import { Button } from "@/components/ui/button";

export type TransactionRow = {
  id: string;
  occurredOn: string;
  description: string;
  amountCents: number;
  category: string | null;
};

export function TransactionTable({ rows }: { rows: TransactionRow[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [category, setCategory] = useState<string>(defaultCategories[0] ?? "Other");
  const [pending, startTransition] = useTransition();

  function toggle(id: string, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((item) => item !== id)));
  }

  function save(ids: string[], nextCategory: string) {
    startTransition(async () => {
      const result = await setTransactionCategory({ ids, category: nextCategory });
      notify(result.ok ? "Category saved." : result.error.message, result.ok ? "ok" : "error");
      if (result.ok) setSelected([]);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          Set selected category
          <select
            className="mt-1 block h-10 rounded-md border border-input bg-background px-3"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {defaultCategories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <Button type="button" variant="outline" disabled={pending || selected.length === 0} onClick={() => save(selected, category)}>
          Apply to {selected.length} selected
        </Button>
      </div>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Transactions</caption>
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2">Select</th>
            <th>Date</th>
            <th>Description</th>
            <th>Amount</th>
            <th>Category</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border">
              <td className="py-2">
                <input
                  aria-label={`Select ${row.description}`}
                  type="checkbox"
                  checked={selected.includes(row.id)}
                  onChange={(event) => toggle(row.id, event.target.checked)}
                />
              </td>
              <td>{row.occurredOn}</td>
              <td>{row.description}</td>
              <td>{fromCents(row.amountCents)}</td>
              <td>
                <label className="sr-only" htmlFor={`category-${row.id}`}>
                  Category for {row.description}
                </label>
                <select
                  id={`category-${row.id}`}
                  className="h-10 rounded-md border border-input bg-background px-2"
                  value={row.category ?? ""}
                  onChange={(event) => save([row.id], event.target.value)}
                >
                  <option value="">Uncategorized</option>
                  {defaultCategories.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
