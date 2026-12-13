import Link from "next/link";
import { plans } from "@bo/shared";
import { guardTenantPage } from "@/actions/tenant";
import { BillingActions } from "@/components/billing-actions";
import { SecondaryPage } from "@/components/shell/secondary-page";
import { createClient } from "@/lib/supabase/server";
import { monthWindow } from "@/lib/quota";

export const dynamic = "force-dynamic";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const supabase = await createClient();
  const window = monthWindow(new Date());
  const [{ data: subscription }, { data: usage }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("plan, status, current_period_end, dodo_customer_id")
      .eq("tenant_id", context.tenantId)
      .maybeSingle(),
    supabase.rpc("tenant_usage", { _tenant: context.tenantId, _from: window.from, _to: window.to }),
  ]);
  const planName = subscription?.plan === "pro" ? "pro" : "free";
  const limits = plans[planName];
  const tokens = (usage ?? []).reduce((sum, row) => sum + Number(row.input_tokens) + Number(row.output_tokens), 0);

  return (
    <SecondaryPage title="Billing">
      <div className="space-y-6">
      <BillingActions
        plan={planName}
        status={subscription?.status ?? "active"}
        renewal={subscription?.current_period_end ?? null}
        tokens={tokens}
        tokenLimit={limits.monthlyTokens}
        canManage={context.role === "owner" || context.role === "admin"}
        hasCustomer={Boolean(subscription?.dodo_customer_id)}
        returned={params.status === "success"}
      />
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Plan comparison</caption>
        <thead>
          <tr>
            <th className="py-2">Limit</th>
            <th>Free</th>
            <th>Pro</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Monthly tokens</td><td>{plans.free.monthlyTokens.toLocaleString("en-US")}</td><td>{plans.pro.monthlyTokens.toLocaleString("en-US")}</td></tr>
          <tr><td>Monthly runs</td><td>{plans.free.monthlyRuns.toLocaleString("en-US")}</td><td>{plans.pro.monthlyRuns.toLocaleString("en-US")}</td></tr>
          <tr><td>Chat per minute</td><td>{plans.free.chatRpm}</td><td>{plans.pro.chatRpm}</td></tr>
          <tr><td>Import rows</td><td>{plans.free.importRows.toLocaleString("en-US")}</td><td>{plans.pro.importRows.toLocaleString("en-US")}</td></tr>
          <tr><td>Members</td><td>{plans.free.members}</td><td>{plans.pro.members}</td></tr>
        </tbody>
      </table>
      <p className="text-sm">
        <Link className="text-primary" href="/app/settings/usage">Usage this month</Link>
      </p>
      </div>
    </SecondaryPage>
  );
}
