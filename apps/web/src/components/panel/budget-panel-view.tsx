"use client";

import Link from "next/link";
import { ArrowUpRight, PiggyBank } from "lucide-react";
import { fromCents } from "@bo/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PanelCharts } from "@/components/charts/panel-charts";
import type { BudgetPanelSnapshot } from "@/lib/panel/budget-snapshot";
import { BudgetSelector } from "./budget-selector";

function KpiCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="shadow-none">
      <CardHeader className="space-y-0 p-3 pb-1">
        <CardTitle className="text-xs font-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-0">
        <p className="text-lg font-semibold tabular-nums">{value}</p>
        {hint ? (
          <Badge variant="secondary" className="mt-2 text-[10px] font-normal">
            {hint}
          </Badge>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function BudgetPanelView({ snapshot }: { snapshot: BudgetPanelSnapshot }) {
  if (!snapshot.selectedBudgetId) {
    return (
      <EmptyState
        icon={PiggyBank}
        title="No budget yet"
        description="Your budget will appear here once you approve a plan in chat."
        action={
          <Button asChild size="sm">
            <Link href="/app">Start in chat</Link>
          </Button>
        }
        className="h-full"
      />
    );
  }

  const over = snapshot.variances.filter((row) => row.status === "over");
  const near = snapshot.variances.filter((row) => row.status === "near");

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-4 pb-4 pt-3">
      <BudgetSelector budgets={snapshot.budgets} selectedBudgetId={snapshot.selectedBudgetId} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline" className="font-normal">
          {snapshot.periodStart} – {snapshot.periodEnd}
        </Badge>
        <span>{snapshot.currency}</span>
      </div>
      <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="charts">Charts</TabsTrigger>
          <TabsTrigger value="proposals">Proposals</TabsTrigger>
        </TabsList>
        <ScrollArea className="min-h-0 flex-1 pt-3">
          <TabsContent value="overview" className="mt-0 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <KpiCard label="Budgeted" value={fromCents(snapshot.budgeted)} />
              <KpiCard label="Spent" value={fromCents(snapshot.spent)} />
              <KpiCard label="Remaining" value={fromCents(snapshot.remaining)} />
              <KpiCard label="Forecast" value={snapshot.hasTransactions ? fromCents(snapshot.forecast) : "n/a"} />
            </div>
            {(over.length > 0 || near.length > 0) && (
              <Card className="shadow-none">
                <CardHeader className="p-3 pb-2">
                  <CardTitle className="text-sm">Attention</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 p-3 pt-0 text-sm">
                  {over.map((row) => (
                    <p key={row.category} className="flex justify-between gap-2">
                      <span className="truncate">{row.category}</span>
                      <Badge variant="destructive">Over</Badge>
                    </p>
                  ))}
                  {near.map((row) => (
                    <p key={row.category} className="flex justify-between gap-2">
                      <span className="truncate">{row.category}</span>
                      <Badge variant="secondary">Near limit</Badge>
                    </p>
                  ))}
                </CardContent>
              </Card>
            )}
            {!snapshot.hasTransactions ? (
              <EmptyState
                title="No transactions yet"
                description="Import transactions to compare spend to your plan."
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link href="/app/import">Import</Link>
                  </Button>
                }
              />
            ) : null}
          </TabsContent>
          <TabsContent value="charts" className="mt-0">
            <PanelCharts variances={snapshot.variances} trend={snapshot.trend} spend={snapshot.spend} />
          </TabsContent>
          <TabsContent value="proposals" className="mt-0 space-y-3">
            {snapshot.pendingProposals > 0 ? (
              <Card className="shadow-none">
                <CardContent className="flex items-center justify-between gap-2 p-4 text-sm">
                  <span>
                    {snapshot.pendingProposals} pending proposal{snapshot.pendingProposals === 1 ? "" : "s"}
                  </span>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/app/proposals">
                      Review
                      <ArrowUpRight className="size-4" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <p className="text-sm text-muted-foreground">No pending proposals for this workspace.</p>
            )}
          </TabsContent>
        </ScrollArea>
      </Tabs>
    </div>
  );
}