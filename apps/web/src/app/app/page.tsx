import Link from "next/link";
import {
  canInvite,
  computeVariance,
  forecastMonthEnd,
  fromCents,
  inclusiveDays,
  monthlyTrend,
  spendByCategory,
} from "@bo/shared";
import { revokeInvite } from "@/actions/tenant";
import { guardTenantPage } from "@/actions/tenant";
import { DashboardCharts } from "@/components/dashboard-charts";
import { InviteForm } from "@/components/workspace-forms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";

type ProfileEmbed = { display_name: string; email: string } | { display_name: string; email: string }[] | null;

function profileOf(value: ProfileEmbed) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ budget?: string; from?: string; to?: string }>;
}) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const [{ data: tenant }, { data: subscription }, { data: members }, { data: invites }, { data: budgets }] =
    await Promise.all([
      supabase.from("tenants").select("name").eq("id", context.tenantId).maybeSingle(),
      supabase.from("subscriptions").select("plan, status").eq("tenant_id", context.tenantId).maybeSingle(),
      supabase.from("memberships").select("id, role, profiles(display_name, email)").eq("tenant_id", context.tenantId),
      supabase.from("invites").select("id, email, role").eq("tenant_id", context.tenantId).eq("status", "pending"),
      supabase.from("budgets").select("id, name, period_start, period_end").eq("tenant_id", context.tenantId).order("period_start", { ascending: false }),
    ]);

  const selected = budgets?.find((budget) => budget.id === params.budget) ?? budgets?.[0];
  const from = params.from || selected?.period_start || today.slice(0, 8) + "01";
  const to = params.to || selected?.period_end || today;
  const { data: lines } = selected
    ? await supabase.from("budget_lines").select("category, amount_cents, locked").eq("budget_id", selected.id)
    : { data: [] };
  const { data: transactions } = await supabase
    .from("transactions")
    .select("occurred_on, amount_cents, category")
    .eq("tenant_id", context.tenantId)
    .gte("occurred_on", from)
    .lte("occurred_on", to);

  const ledger = (transactions ?? []).map((row) => ({
    occurredOn: row.occurred_on,
    amountCents: row.amount_cents,
    category: row.category,
  }));
  const variances = computeVariance(
    (lines ?? []).map((line) => ({ category: line.category, amountCents: line.amount_cents, locked: line.locked })),
    ledger,
  );
  const spent = variances.reduce((sum, row) => sum + row.actual, 0);
  const budgeted = variances.reduce((sum, row) => sum + row.budgeted, 0);
  const forecast = forecastMonthEnd(ledger, today, { start: from, end: to }).reduce((sum, row) => sum + row.forecastCents, 0);
  const trend = monthlyTrend(ledger, 6, to);
  const spend = spendByCategory(ledger, { start: from, end: to });
  const { data: insights } = await supabase
    .from("agent_runs")
    .select("summary, created_at")
    .eq("tenant_id", context.tenantId)
    .eq("kind", "analyst")
    .order("created_at", { ascending: false })
    .limit(1);
  const insight = insights?.[0];
  const empty = (transactions ?? []).length === 0 && (budgets ?? []).length === 0;
  const { data: approval } = selected
    ? await supabase
        .from("audit_log")
        .select("created_at, actor_id")
        .eq("tenant_id", context.tenantId)
        .eq("action", "apply_create_budget")
        .eq("entity_id", selected.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };
  const approver = approval?.actor_id
    ? (await supabase.from("profiles").select("display_name").eq("id", approval.actor_id).maybeSingle()).data?.display_name
    : null;
  const elapsed = inclusiveDays(from, today > to ? to : today) ?? 0;
  const period = inclusiveDays(from, to) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">{tenant?.name ?? "Workspace"}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {context.role} · {subscription?.plan ?? "free"} · {elapsed} of {period} days
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2" method="get">
          <label className="text-sm">
            Budget
            <select name="budget" defaultValue={selected?.id ?? ""} className="mt-1 block h-10 rounded-md border border-input bg-background px-3">
              {(budgets ?? []).map((budget) => (
                <option key={budget.id} value={budget.id}>
                  {budget.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            From
            <input name="from" type="date" defaultValue={from} className="mt-1 block h-10 rounded-md border border-input bg-background px-3" />
          </label>
          <label className="text-sm">
            To
            <input name="to" type="date" defaultValue={to} className="mt-1 block h-10 rounded-md border border-input bg-background px-3" />
          </label>
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>
      </div>

      {insight?.summary ? (
        <Card>
          <h2 className="text-lg font-medium">Latest weekly insight</h2>
          <p className="mt-2 text-sm">{insight.summary}</p>
          <p className="mt-2 text-xs text-muted-foreground">{insight.created_at.slice(0, 10)}</p>
        </Card>
      ) : null}

      {(budgets ?? []).length === 0 ? (
        <Card>
          <h2 className="text-lg font-medium">No budget yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Answer a few questions in chat and approve the draft. The dashboard updates from that budget.</p>
          <Button asChild className="mt-4">
            <Link href="/app/chat">Build your budget in chat</Link>
          </Button>
        </Card>
      ) : null}
      {approval ? (
        <p className="text-sm text-muted-foreground">
          Created by AI, approved by {approver || "a member"} on {approval.created_at.slice(0, 10)}
        </p>
      ) : null}

      {empty ? (
        <Card>
          <h2 className="text-lg font-medium">No money data yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Import a CSV to see spending next to the budget.</p>
          <Button asChild className="mt-4" variant="outline">
            <Link href="/app/import">Import transactions</Link>
          </Button>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Kpi label="Budgeted" value={fromCents(budgeted)} />
            <Kpi label="Spent" value={fromCents(spent)} />
            <Kpi label="Remaining" value={fromCents(budgeted - spent)} />
            <Kpi label="Forecast month-end" value={fromCents(forecast)} />
          </div>
          <DashboardCharts variances={variances} trend={trend} spend={spend} />
          <div className="grid gap-4 md:grid-cols-2">
            <StatusList title="Over budget" rows={variances.filter((row) => row.status === "over")} />
            <StatusList title="Near limit" rows={variances.filter((row) => row.status === "near")} />
          </div>
        </>
      )}

      <Card>
        <h2 className="text-lg font-medium">People</h2>
        <ul className="mt-4 space-y-2 text-sm">
          {(members ?? []).map((member) => {
            const profile = profileOf(member.profiles);
            return (
              <li key={member.id} className="flex justify-between gap-4">
                <span>{profile?.display_name ?? "Member"}</span>
                <span className="text-muted-foreground">
                  {profile?.email} · {member.role}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
      {canInvite(context.role) ? (
        <Card>
          <h2 className="text-lg font-medium">Invite a teammate</h2>
          <div className="mt-4">
            <InviteForm />
          </div>
          <ul className="mt-4 space-y-2 text-sm">
            {(invites ?? []).map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3">
                <Link className="text-primary" href={`/invite/${invite.id}`}>
                  {invite.email} · {invite.role}
                </Link>
                <form action={revokeInvite}>
                  <input type="hidden" name="inviteId" value={invite.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Revoke
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </Card>
  );
}

function StatusList({
  title,
  rows,
}: {
  title: string;
  rows: { category: string; actual: number; budgeted: number }[];
}) {
  return (
    <Card>
      <h2 className="text-lg font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">None.</p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {rows.map((row) => (
            <li key={row.category} className="flex justify-between">
              <span>{row.category}</span>
              <span>
                {fromCents(row.actual)} / {fromCents(row.budgeted)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
