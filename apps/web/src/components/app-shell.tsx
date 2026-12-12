import type { ReactNode } from "react";
import Link from "next/link";
import { signOut } from "@/actions/auth";
import { switchWorkspace } from "@/actions/tenant";
import { Button } from "@/components/ui/button";

export type ShellMembership = {
  tenantId: string;
  name: string;
  role: string;
};

export function AppShell({
  email,
  activeTenantId,
  memberships,
  pendingProposals,
  billingWarning,
  children,
}: {
  email: string;
  activeTenantId: string | null;
  memberships: ShellMembership[];
  pendingProposals: number;
  billingWarning: string | null;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <nav className="flex flex-wrap items-center gap-4 text-sm" aria-label="Product">
            <Link href="/app" className="font-semibold tracking-wide">
              Bo
            </Link>
            <Link href="/app/budgets">Budgets</Link>
            <Link href="/app/transactions">Transactions</Link>
            <Link href="/app/import">Import</Link>
            <Link href="/app/chat">Analyst</Link>
            <Link href="/app/proposals">
              Proposals{pendingProposals > 0 ? <span className="ml-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{pendingProposals}</span> : null}
            </Link>
            <Link href="/app/settings/billing">Billing</Link>
          </nav>
          {memberships.length > 0 ? (
            <form action={switchWorkspace} className="flex items-center gap-2">
              <label className="sr-only" htmlFor="tenantId">
                Active workspace
              </label>
              <select
                id="tenantId"
                name="tenantId"
                defaultValue={activeTenantId ?? memberships[0]?.tenantId}
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                {memberships.map((membership) => (
                  <option key={membership.tenantId} value={membership.tenantId}>
                    {membership.name} ({membership.role})
                  </option>
                ))}
              </select>
              <Button type="submit" variant="outline" size="sm">
                Switch
              </Button>
            </form>
          ) : null}
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span>{email}</span>
            <form action={signOut}>
              <Button type="submit" variant="ghost" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      {billingWarning ? <p className="bg-destructive/10 px-6 py-2 text-sm text-destructive">{billingWarning}</p> : null}
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </div>
  );
}
