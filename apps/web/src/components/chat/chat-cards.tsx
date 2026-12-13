"use client";

import { useState } from "react";
import Link from "next/link";
import { fromCents, type BudgetPlan, type TrendPoint } from "@bo/shared";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function statusBadge(status: string) {
  if (status === "pending") return <Badge variant="secondary">Pending</Badge>;
  if (status === "applied") return <Badge>Applied</Badge>;
  if (status === "rejected") return <Badge variant="destructive">Rejected</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

export function PlanCard({
  plan,
  proposalId,
  status,
  decisionError,
  warnings,
  canApprove,
  onDecide,
}: {
  plan: BudgetPlan;
  proposalId: string;
  status: string;
  decisionError?: string;
  warnings: string[];
  canApprove: boolean;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
}) {
  const total = plan.lines.reduce((sum, line) => sum + line.amount, 0);
  const pending = status === "pending";
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <Card className="shadow-none">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{plan.name}</CardTitle>
          {statusBadge(status)}
        </div>
        <CardDescription>
          {plan.currency} · {plan.periodStart} to {plan.periodEnd}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead className="hidden sm:table-cell">Rationale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plan.lines.map((line) => (
                <TableRow key={line.category}>
                  <TableCell>
                    {line.category}
                    {line.locked ? <Badge variant="outline" className="ml-2 text-[10px]">Locked</Badge> : null}
                  </TableCell>
                  <TableCell className="tabular-nums">{fromCents(line.amount)}</TableCell>
                  <TableCell className="hidden max-w-[12rem] truncate text-muted-foreground sm:table-cell">{line.rationale}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="tabular-nums font-medium">{fromCents(total)}</TableCell>
                <TableCell className="hidden sm:table-cell text-muted-foreground">Savings {fromCents(plan.savingsGoal)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        {plan.assumptions.length > 0 ? (
          <Accordion type="single" collapsible>
            <AccordionItem value="assumptions">
              <AccordionTrigger className="text-sm">Assumptions</AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">{plan.assumptions.join(" ")}</AccordionContent>
            </AccordionItem>
          </Accordion>
        ) : null}
        {warnings.map((warning) => (
          <p key={warning} className="text-sm text-muted-foreground">
            {warning}
          </p>
        ))}
        {decisionError ? <p className="text-sm text-destructive">{decisionError}</p> : null}
      </CardContent>
      {pending && canApprove ? (
        <CardFooter className="gap-2">
          <Button type="button" onClick={() => setConfirmOpen(true)}>
            Approve
          </Button>
          <Button type="button" variant="outline" onClick={() => void onDecide(proposalId, "reject")}>
            Reject
          </Button>
          <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Approve this budget?</DialogTitle>
                <DialogDescription>
                  Total {fromCents(total)} across {plan.lines.length} categories for {plan.periodStart} to {plan.periodEnd}.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    setConfirmOpen(false);
                    void onDecide(proposalId, "approve");
                  }}
                >
                  Approve plan
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardFooter>
      ) : null}
      {status === "applied" ? (
        <CardFooter>
          <p className="text-sm text-primary">Approved. Your live budget panel has been updated.</p>
        </CardFooter>
      ) : null}
    </Card>
  );
}

export function KpiInlineCard({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {rows.map((row) => (
        <Card key={row.label} className="shadow-none">
          <CardContent className="p-3">
            <p className="text-xs text-muted-foreground">{row.label}</p>
            <p className="font-medium tabular-nums">{row.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function BudgetStatusCard({ categories }: { categories: { category: string; display: string; status: string }[] }) {
  return (
    <Card className="shadow-none">
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableBody>
            {categories.map((row) => (
              <TableRow key={row.category}>
                <TableCell>{row.display}</TableCell>
                <TableCell className="text-muted-foreground">{row.status}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ForecastInlineCard({ forecastTotal, trend }: { forecastTotal: string; trend: TrendPoint[] }) {
  return (
    <Card className="shadow-none">
      <CardContent className="space-y-2 p-4 text-sm">
        <p>
          Forecast month-end spend: <span className="font-medium tabular-nums">{forecastTotal}</span>
        </p>
        <p className="text-muted-foreground">
          {trend.length > 0 ? `${trend.length} months of history in your workspace.` : "Not enough history for a trend yet."}
        </p>
      </CardContent>
    </Card>
  );
}

export function TransactionsInlineCard({ rows }: { rows: { id: string; occurredOn: string; description: string; amountCents: number }[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No matching transactions.</p>;
  return (
    <Card className="shadow-none">
      <CardContent className="max-h-48 overflow-auto p-0">
        <Table>
          <TableBody>
            {rows.slice(0, 8).map((row) => (
              <TableRow key={row.id}>
                <TableCell className="whitespace-nowrap">{row.occurredOn}</TableCell>
                <TableCell className="max-w-[10rem] truncate">{row.description}</TableCell>
                <TableCell className="tabular-nums">{fromCents(row.amountCents)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ProposalInlineCard({
  proposalId,
  fromCategory,
  toCategory,
  amountCents,
  status,
}: {
  proposalId: string;
  fromCategory: string;
  toCategory: string;
  amountCents: number;
  status: string;
}) {
  return (
    <Card className="shadow-none">
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span>Reallocation</span>
          {statusBadge(status)}
        </div>
        <p>
          Move {fromCents(amountCents)} from {fromCategory} to {toCategory}.
        </p>
        <Button asChild variant="link" className="h-auto p-0">
          <Link href={`/app/proposals?id=${proposalId}`}>Open proposal</Link>
        </Button>
      </CardContent>
    </Card>
  );
}