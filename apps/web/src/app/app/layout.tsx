import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell, type ShellMembership } from "@/components/app-shell";
import { Toaster } from "@/components/toast";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";
import { relatedName } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const { data: rows } = await supabase
    .from("memberships")
    .select("tenant_id, role, tenants(name)")
    .eq("user_id", user.id);

  const memberships: ShellMembership[] = (rows ?? []).map((row) => ({
    tenantId: row.tenant_id,
    role: row.role,
    name: relatedName(row.tenants),
  }));

  let activeTenantId: string | null = null;
  try {
    activeTenantId = (await getTenantContext()).tenantId;
  } catch (error) {
    if (!(error instanceof TenantAccessError)) {
      throw error;
    }
  }

  let pendingProposals = 0;
  let billingWarning: string | null = null;
  if (activeTenantId) {
    const [{ count }, { data: subscription }] = await Promise.all([
      supabase.from("action_proposals").select("id", { count: "exact", head: true }).eq("tenant_id", activeTenantId).eq("status", "pending"),
      supabase.from("subscriptions").select("status, grace_until").eq("tenant_id", activeTenantId).maybeSingle(),
    ]);
    pendingProposals = count ?? 0;
    if (subscription && (subscription.status === "on_hold" || subscription.status === "failed" || subscription.status === "past_due")) {
      billingWarning = "A payment needs attention. Update billing within the grace period to keep Pro.";
    }
  }

  return (
    <AppShell email={user.email ?? "Signed in"} activeTenantId={activeTenantId} memberships={memberships} pendingProposals={pendingProposals} billingWarning={billingWarning}>
      {children}
      <Toaster />
    </AppShell>
  );
}
