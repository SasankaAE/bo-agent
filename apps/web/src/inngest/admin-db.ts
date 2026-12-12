import { createClient } from "@supabase/supabase-js";
import { supabaseAgentStore, type AgentStore } from "@bo/agents";
import type { Database } from "@bo/db/types";

const tenantIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Background jobs need the Supabase URL and service role key.");
  }
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function adminDb(tenantId: string): AgentStore {
  if (!tenantIdPattern.test(tenantId)) {
    throw new Error("A tenant id is required.");
  }
  return supabaseAgentStore(serviceClient(), tenantId, "");
}

export async function listActiveTenantIds(): Promise<string[]> {
  const result = await serviceClient()
    .from("subscriptions")
    .select("tenant_id")
    .in("status", ["active", "trialing"]);
  if (result.error) throw new Error("tenant list failed");
  return (result.data ?? []).map((row) => row.tenant_id);
}

function requireTenant(tenantId: string) {
  if (!tenantIdPattern.test(tenantId)) {
    throw new Error("A tenant id is required.");
  }
}

export async function insertUsageEvent(
  tenantId: string,
  event: { userId: string; kind: string; model: string; inputTokens: number; outputTokens: number },
) {
  requireTenant(tenantId);
  const result = await serviceClient().from("usage_events").insert({
    tenant_id: tenantId,
    actor_id: event.userId || null,
    user_id: event.userId || null,
    name: event.kind.slice(0, 80),
    kind: event.kind.slice(0, 80),
    model: event.model.slice(0, 120),
    quantity: 1,
    input_tokens: event.inputTokens,
    output_tokens: event.outputTokens,
  });
  if (result.error) throw new Error("usage insert failed");
}

export async function sumUsage(tenantId: string, from: string, to: string): Promise<{ tokens: number; runs: number }> {
  requireTenant(tenantId);
  const result = await serviceClient().rpc("tenant_usage", { _tenant: tenantId, _from: from, _to: to });
  if (result.error) throw new Error("usage read failed");
  return (result.data ?? []).reduce(
    (sum, row) => ({
      tokens: sum.tokens + Number(row.input_tokens) + Number(row.output_tokens),
      runs: sum.runs + Number(row.runs),
    }),
    { tokens: 0, runs: 0 },
  );
}

export async function readSubscription(tenantId: string) {
  requireTenant(tenantId);
  const result = await serviceClient()
    .from("subscriptions")
    .select("plan, status, current_period_end, grace_until, dodo_customer_id, dodo_subscription_id")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (result.error) throw new Error("subscription read failed");
  return result.data;
}

export async function claimWebhook(webhookId: string, type: string): Promise<boolean> {
  const result = await serviceClient().from("processed_webhooks").insert({ webhook_id: webhookId, type: type.slice(0, 80) });
  if (!result.error) return true;
  if (result.error.code === "23505") return false;
  throw new Error("webhook claim failed");
}

export async function tenantIdForSubscription(subscriptionId: string): Promise<string | null> {
  const result = await serviceClient()
    .from("subscriptions")
    .select("tenant_id")
    .eq("dodo_subscription_id", subscriptionId)
    .maybeSingle();
  if (result.error) throw new Error("subscription lookup failed");
  return result.data?.tenant_id ?? null;
}

export async function updateTenantSubscription(
  tenantId: string,
  patch: {
    plan?: "free" | "pro";
    status?: string;
    current_period_end?: string | null;
    grace_until?: string | null;
    dodo_customer_id?: string | null;
    dodo_subscription_id?: string | null;
  },
) {
  requireTenant(tenantId);
  const result = await serviceClient().from("subscriptions").update(patch).eq("tenant_id", tenantId);
  if (result.error) throw new Error("subscription update failed");
  const audit = await serviceClient().rpc("record_system_audit", {
    p_tenant: tenantId,
    p_action: "plan_change",
    p_entity: "subscriptions",
    p_entity_id: tenantId,
    p_metadata: { plan: patch.plan ?? "", status: patch.status ?? "" },
  });
  if (audit.error) throw new Error("audit write failed");
}

export async function listProposalExpiryTenantIds(): Promise<string[]> {
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const result = await serviceClient().from("action_proposals").select("tenant_id").eq("status", "pending").lt("created_at", cutoff);
  if (result.error) throw new Error("proposal scan failed");
  return [...new Set((result.data ?? []).map((row) => row.tenant_id))];
}

export async function expireTenantProposals(tenantId: string) {
  requireTenant(tenantId);
  const result = await serviceClient().rpc("expire_old_proposals", { _tenant: tenantId });
  if (result.error) throw new Error("proposal expiry failed");
}

export async function listDowngradeTenantIds(nowIso: string): Promise<string[]> {
  const client = serviceClient();
  const canceled = await client
    .from("subscriptions")
    .select("tenant_id")
    .eq("plan", "pro")
    .eq("status", "canceled")
    .lte("current_period_end", nowIso);
  const grace = await client
    .from("subscriptions")
    .select("tenant_id")
    .eq("plan", "pro")
    .in("status", ["on_hold", "failed", "past_due"])
    .lte("grace_until", nowIso);
  if (canceled.error || grace.error) throw new Error("downgrade scan failed");
  return [...new Set([...(canceled.data ?? []), ...(grace.data ?? [])].map((row) => row.tenant_id))];
}
