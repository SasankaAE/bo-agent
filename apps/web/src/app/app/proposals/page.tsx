import { fromCents } from "@bo/shared";
import { guardTenantPage } from "@/actions/tenant";
import { createClient } from "@/lib/supabase/server";

export default async function ProposalsPage() {
  const context = await guardTenantPage();
  const supabase = await createClient();
  const { data } = await supabase
    .from("action_proposals")
    .select("id, from_category, to_category, amount_cents, reason, status")
    .eq("tenant_id", context.tenantId)
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold">Proposals</h1>
      <p className="text-sm text-muted-foreground">Pending moves stay here until a person approves them. Approval arrives in a later update.</p>
      <ul className="space-y-3">
        {(data ?? []).length === 0 ? <li className="text-sm text-muted-foreground">No proposals yet.</li> : null}
        {(data ?? []).map((proposal) => (
          <li key={proposal.id} className="rounded-lg border border-border p-4 text-sm">
            <p className="font-medium">Pending approval</p>
            <p>
              Move {fromCents(proposal.amount_cents)} from {proposal.from_category} to {proposal.to_category}.
            </p>
            <p className="text-muted-foreground">{proposal.reason}</p>
            <p>{proposal.status}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
