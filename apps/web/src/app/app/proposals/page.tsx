import { canInvite } from "@bo/shared";
import { guardTenantPage } from "@/actions/tenant";
import { ProposalList, type ProposalCard } from "@/components/proposal-list";
import { createClient } from "@/lib/supabase/server";

const statuses = new Set(["pending", "approved", "rejected", "applied", "expired"]);

export default async function ProposalsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; id?: string }>;
}) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const status = params.status && statuses.has(params.status) ? params.status : "all";
  const supabase = await createClient();
  let query = supabase
    .from("action_proposals")
    .select("id, kind, from_category, to_category, amount_cents, from_before, from_after, to_before, to_after, reason, status, created_at")
    .eq("tenant_id", context.tenantId)
    .order("created_at", { ascending: false });
  if (status !== "all") query = query.eq("status", status);
  const { data } = await query;
  const proposals: ProposalCard[] = (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind,
    fromCategory: row.from_category ?? "",
    toCategory: row.to_category ?? "",
    amountCents: row.amount_cents ?? 0,
    fromBefore: row.from_before ?? 0,
    fromAfter: row.from_after ?? 0,
    toBefore: row.to_before ?? 0,
    toAfter: row.to_after ?? 0,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
  }));

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold">Proposals</h1>
      <p className="text-sm text-muted-foreground">An agent can only suggest a move. An owner or admin applies it once.</p>
      <ProposalList proposals={proposals} status={status} focusId={params.id ?? null} canDecide={canInvite(context.role)} />
    </div>
  );
}
