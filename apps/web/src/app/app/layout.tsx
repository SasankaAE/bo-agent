import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { canInvite } from "@bo/shared";
import { AppShell } from "@/components/shell/app-shell";
import { BudgetPanel } from "@/components/panel/budget-panel";
import { groupThreads, listChatThreads } from "@/lib/chat/threads";
import { loadBudgetPanelSnapshot } from "@/lib/panel/budget-snapshot";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";
import { relatedName } from "@/lib/utils";
import type { ShellMembership } from "@/components/shell/types";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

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
  let role = "viewer";
  let canApprove = false;
  try {
    const context = await getTenantContext();
    activeTenantId = context.tenantId;
    role = context.role;
    canApprove = canInvite(context.role);
  } catch (error) {
    if (!(error instanceof TenantAccessError)) throw error;
  }

  let pendingProposals = 0;
  let planName: "free" | "pro" = "free";
  let billingWarning: string | null = null;
  let panelSnapshot = null;
  let threads = groupThreads([], new Date().toISOString().slice(0, 10));

  if (activeTenantId) {
    const today = new Date().toISOString().slice(0, 10);
    const [proposalCount, subscription, threadList, snapshot] = await Promise.all([
      supabase.from("action_proposals").select("id", { count: "exact", head: true }).eq("tenant_id", activeTenantId).eq("status", "pending"),
      supabase.from("subscriptions").select("status, grace_until, plan").eq("tenant_id", activeTenantId).maybeSingle(),
      listChatThreads(activeTenantId, user.id),
      loadBudgetPanelSnapshot(activeTenantId),
    ]);
    pendingProposals = proposalCount.count ?? 0;
    planName = subscription.data?.plan === "pro" ? "pro" : "free";
    if (subscription.data && (subscription.data.status === "on_hold" || subscription.data.status === "failed" || subscription.data.status === "past_due")) {
      billingWarning = "A payment needs attention. Update billing within the grace period to keep Pro.";
    }
    threads = groupThreads(threadList, today);
    panelSnapshot = snapshot;
  }

  return (
    <AppShell
      email={user.email ?? "Signed in"}
      activeTenantId={activeTenantId}
      memberships={memberships}
      role={role}
      canApprove={canApprove}
      planName={planName}
      pendingProposals={pendingProposals}
      billingWarning={billingWarning}
      threads={threads}
      panel={panelSnapshot ? <BudgetPanel snapshot={panelSnapshot} /> : <BudgetPanel snapshot={emptyPanel()} />}
    >
      {children}
    </AppShell>
  );
}

function emptyPanel() {
  return {
    budgets: [],
    selectedBudgetId: null,
    periodStart: "",
    periodEnd: "",
    currency: "USD",
    budgeted: 0,
    spent: 0,
    remaining: 0,
    forecast: 0,
    variances: [],
    trend: [],
    spend: [],
    pendingProposals: 0,
    approvalLabel: null,
    hasTransactions: false,
  };
}