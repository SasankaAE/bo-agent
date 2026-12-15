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

export async function webhookProcessed(webhookId: string): Promise<boolean> {
  const result = await serviceClient().from("processed_webhooks").select("webhook_id").eq("webhook_id", webhookId).maybeSingle();
  if (result.error) throw new Error(`webhook read failed: ${result.error.code} ${result.error.message}`);
  return Boolean(result.data);
}

export async function rememberWebhook(webhookId: string, type: string): Promise<void> {
  const result = await serviceClient().from("processed_webhooks").insert({ webhook_id: webhookId, type: type.slice(0, 80) });
  if (!result.error || result.error.code === "23505") return;
  throw new Error(`webhook record failed: ${result.error.code} ${result.error.message}`);
}

export async function tenantIdForSubscription(subscriptionId: string): Promise<string | null> {
  const result = await serviceClient()
    .from("subscriptions")
    .select("tenant_id")
    .eq("dodo_subscription_id", subscriptionId)
    .maybeSingle();
  if (result.error) throw new Error(`subscription lookup failed: ${result.error.code} ${result.error.message}`);
  return result.data?.tenant_id ?? null;
}

export async function tenantIdForCustomer(customerId: string): Promise<string | null> {
  const result = await serviceClient()
    .from("subscriptions")
    .select("tenant_id")
    .eq("dodo_customer_id", customerId)
    .maybeSingle();
  if (result.error) throw new Error(`customer lookup failed: ${result.error.code} ${result.error.message}`);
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
  const client = serviceClient();
  const existing = await client.from("subscriptions").select("tenant_id").eq("tenant_id", tenantId).maybeSingle();
  if (existing.error) throw new Error(`subscription read failed: ${existing.error.code} ${existing.error.message}`);
  const row = {
    ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.current_period_end !== undefined ? { current_period_end: patch.current_period_end } : {}),
    ...(patch.grace_until !== undefined ? { grace_until: patch.grace_until } : {}),
    ...(patch.dodo_customer_id !== undefined ? { dodo_customer_id: patch.dodo_customer_id } : {}),
    ...(patch.dodo_subscription_id !== undefined ? { dodo_subscription_id: patch.dodo_subscription_id } : {}),
  };
  const result = existing.data
    ? await client.from("subscriptions").update(row).eq("tenant_id", tenantId).select("tenant_id, plan, status")
    : await client
        .from("subscriptions")
        .insert({ tenant_id: tenantId, plan: patch.plan ?? "free", status: patch.status ?? "active", ...row })
        .select("tenant_id, plan, status");
  if (result.error) throw new Error(`subscription write failed: ${result.error.code} ${result.error.message}`);
  if (!result.data?.length) throw new Error("subscription write failed: no row");
  const audit = await client.rpc("record_system_audit", {
    p_tenant: tenantId,
    p_action: "plan_change",
    p_entity: "subscriptions",
    p_entity_id: tenantId,
    p_metadata: { plan: patch.plan ?? "", status: patch.status ?? "" },
  });
  if (audit.error) throw new Error(`audit write failed: ${audit.error.code} ${audit.error.message}`);
}

export async function listProposalExpiryTenantIds(): Promise<string[]> {
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const result = await serviceClient().from("action_proposals").select("tenant_id").eq("status", "pending").lt("created_at", cutoff);
  if (result.error) throw new Error("proposal scan failed");
  return [...new Set((result.data ?? []).map((row) => row.tenant_id))];
}

export async function listStaleProposalThreads(tenantId: string): Promise<string[]> {
  requireTenant(tenantId);
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const result = await serviceClient()
    .from("action_proposals")
    .select("thread_id")
    .eq("tenant_id", tenantId)
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .not("thread_id", "is", null);
  if (result.error) return [];
  return [...new Set((result.data ?? []).flatMap((row) => (row.thread_id ? [row.thread_id] : [])))];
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
