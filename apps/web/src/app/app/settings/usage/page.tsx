import Link from "next/link";
import { plans } from "@bo/shared";
import { guardTenantPage } from "@/actions/tenant";
import { UsageChart } from "@/components/usage-chart";
import { createClient } from "@/lib/supabase/server";
import { monthWindow } from "@/lib/quota";

export default async function UsagePage() {
  const context = await guardTenantPage();
  const supabase = await createClient();
  const window = monthWindow(new Date());
  const [{ data: subscription }, { data: usage }] = await Promise.all([
    supabase.from("subscriptions").select("plan").eq("tenant_id", context.tenantId).maybeSingle(),
    supabase.rpc("tenant_usage", { _tenant: context.tenantId, _from: window.from, _to: window.to }),
  ]);
  const planName = subscription?.plan === "pro" ? "pro" : "free";
  const limits = plans[planName];
  const rows = usage ?? [];
  const tokens = rows.reduce((sum, row) => sum + Number(row.input_tokens) + Number(row.output_tokens), 0);
  const runs = rows.reduce((sum, row) => sum + Number(row.runs), 0);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    const day = String(row.day);
    byDay.set(day, (byDay.get(day) ?? 0) + Number(row.input_tokens) + Number(row.output_tokens));
  }
  const points = [...byDay.entries()].map(([day, total]) => ({ day, tokens: total }));
  const percent = Math.min(100, Math.round((tokens / limits.monthlyTokens) * 100));

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Usage</h1>
      <p className="text-sm text-muted-foreground">
        {tokens.toLocaleString("en-US")} tokens · {runs.toLocaleString("en-US")} runs · {percent}% of the {planName} token quota.
      </p>
      <UsageChart points={points} />
      <p className="text-sm">
        <Link className="text-primary" href="/app/settings/billing">Plans and billing</Link>
      </p>
    </div>
  );
}
