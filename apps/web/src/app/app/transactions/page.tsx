import Link from "next/link";
import { defaultCategories, sanitizeText } from "@bo/shared";
import { autoCategorize } from "@/actions/finance";
import { guardTenantPage } from "@/actions/tenant";
import { SecondaryPage } from "@/components/shell/secondary-page";
import { TransactionTable } from "@/components/transaction-table";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";

const pageSize = 50;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; from?: string; to?: string; category?: string; q?: string }>;
}) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1") || 1);
  const queryText = sanitizeText(params.q ?? "", 80).replace(/[%_]/g, "");
  const supabase = await createClient();

  let request = supabase
    .from("transactions")
    .select("id, occurred_on, description, amount_cents, category", { count: "exact" })
    .eq("tenant_id", context.tenantId)
    .order("occurred_on", { ascending: false });
  if (params.from) request = request.gte("occurred_on", params.from);
  if (params.to) request = request.lte("occurred_on", params.to);
  if (params.category) request = request.eq("category", params.category);
  if (queryText) request = request.ilike("description", `%${queryText}%`);

  const { data, count } = await request.range((page - 1) * pageSize, page * pageSize - 1);
  const pages = Math.max(1, Math.ceil((count ?? 0) / pageSize));

  return (
    <SecondaryPage title="Transactions">
      <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <form action={autoCategorize}>
          <Button type="submit" variant="outline">
            Auto-categorize
          </Button>
        </form>
      </div>
      <form className="grid gap-3 sm:grid-cols-4" method="get">
        <label className="text-sm">
          From
          <input name="from" type="date" defaultValue={params.from ?? ""} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3" />
        </label>
        <label className="text-sm">
          To
          <input name="to" type="date" defaultValue={params.to ?? ""} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3" />
        </label>
        <label className="text-sm">
          Category
          <select name="category" defaultValue={params.category ?? ""} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3">
            <option value="">All</option>
            {defaultCategories.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Search
          <input name="q" defaultValue={params.q ?? ""} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3" />
        </label>
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>
      {(data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions match these filters.</p>
      ) : (
        <TransactionTable
          rows={(data ?? []).map((row) => ({
            id: row.id,
            occurredOn: row.occurred_on,
            description: row.description,
            amountCents: row.amount_cents,
            category: row.category,
          }))}
        />
      )}
      <nav className="flex items-center gap-3 text-sm" aria-label="Pagination">
        {page > 1 ? (
          <Link className="text-primary" href={pageHref(params, page - 1)}>
            Previous
          </Link>
        ) : null}
        <span>
          Page {page} of {pages}
        </span>
        {page < pages ? (
          <Link className="text-primary" href={pageHref(params, page + 1)}>
            Next
          </Link>
        ) : null}
      </nav>
      </div>
    </SecondaryPage>
  );
}

function pageHref(params: { from?: string; to?: string; category?: string; q?: string }, page: number) {
  const search = new URLSearchParams();
  if (params.from) search.set("from", params.from);
  if (params.to) search.set("to", params.to);
  if (params.category) search.set("category", params.category);
  if (params.q) search.set("q", params.q);
  search.set("page", String(page));
  return `/app/transactions?${search.toString()}`;
}
