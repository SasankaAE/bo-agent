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
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []).map((row) => row.tenant_id);
}
