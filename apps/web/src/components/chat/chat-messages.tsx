"use client";

import type { UIMessage } from "ai";
import { Loader2 } from "lucide-react";
import { fromCents, type BudgetPlan } from "@bo/shared";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AskUserForm } from "./ask-user-form";
import { ChatMarkdown } from "./chat-markdown";
import {
  BudgetStatusCard,
  ForecastInlineCard,
  PlanCard,
  ProposalInlineCard,
  TransactionsInlineCard,
} from "./chat-cards";
import { toolLabels } from "./tool-labels";

export function ChatMessages({
  messages,
  canApprove,
  readOnly,
  decisions,
  decisionErrors,
  busy,
  onDecide,
  onAnswer,
}: {
  messages: UIMessage[];
  canApprove: boolean;
  readOnly: boolean;
  decisions: Record<string, string>;
  decisionErrors: Record<string, string>;
  busy: boolean;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
  onAnswer: (toolCallId: string, output: { skipped: boolean; answers: { id: string; value: string | number | string[] }[] }) => Promise<void>;
}) {
  return (
    <ul className="space-y-6 px-1 py-6" aria-live="polite">
      {messages.map((message) => (
        <li key={message.id} className="flex gap-3">
          <Avatar className="mt-1 size-8 shrink-0">
            <AvatarFallback className="text-xs">{message.role === "user" ? "You" : "Bo"}</AvatarFallback>
          </Avatar>
          <div className={`min-w-0 flex-1 space-y-2 ${message.role === "user" ? "rounded-lg bg-muted px-3 py-2" : ""}`}>
            <p className="text-xs font-medium text-muted-foreground">{message.role === "user" ? "You" : "Assistant"}</p>
            <MessageParts
              parts={message.parts}
              canApprove={canApprove && !readOnly}
              readOnly={readOnly}
              decisions={decisions}
              decisionErrors={decisionErrors}
              busy={busy}
              onDecide={onDecide}
              onAnswer={onAnswer}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MessageParts({
  parts,
  canApprove,
  readOnly,
  decisions,
  decisionErrors,
  busy,
  onDecide,
  onAnswer,
}: {
  parts: UIMessage["parts"];
  canApprove: boolean;
  readOnly: boolean;
  decisions: Record<string, string>;
  decisionErrors: Record<string, string>;
  busy: boolean;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
  onAnswer: (toolCallId: string, output: { skipped: boolean; answers: { id: string; value: string | number | string[] }[] }) => Promise<void>;
}) {
  return (
    <div className="space-y-3 text-sm">
      {parts.map((part, index) => {
        const kind = String(part.type);
        if (kind === "data-status" && "data" in part) {
          const data = part.data as { label?: string };
          return data.label ? (
            <Badge key={index} variant="secondary">
              {data.label}
            </Badge>
          ) : null;
        }
        if (part.type === "text") return <ChatMarkdown key={index} text={part.text} />;
        if (part.type === "tool-ask_user" && "toolCallId" in part && "state" in part) {
          return (
            <AskUserForm
              key={part.toolCallId}
              part={{ toolCallId: part.toolCallId, state: part.state, input: "input" in part ? part.input : undefined }}
              busy={busy}
              readOnly={readOnly}
              onAnswer={onAnswer}
            />
          );
        }
        if (!part.type.startsWith("tool-")) return null;
        const name = part.type.slice("tool-".length);
        const state = "state" in part ? part.state : "";
        const output = "output" in part ? part.output : undefined;
        const running = state !== "output-available";
        return (
          <Collapsible key={index} defaultOpen={running || name === "propose_budget_plan"}>
            <CollapsibleTrigger className="flex w-full min-h-10 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-xs text-muted-foreground">
              {running ? <Loader2 className="size-3.5 animate-spin" /> : null}
              <span>{toolLabels[name] ?? name}</span>
              <Badge variant="secondary" className="ml-auto text-[10px]">
                {running ? "Running" : "Done"}
              </Badge>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              {state === "output-available" ? (
                <ToolResult
                  name={name}
                  output={output}
                  canApprove={canApprove}
                  decisions={decisions}
                  decisionErrors={decisionErrors}
                  onDecide={onDecide}
                />
              ) : null}
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}

function ToolResult({
  name,
  output,
  canApprove,
  decisions,
  decisionErrors,
  onDecide,
}: {
  name: string;
  output: unknown;
  canApprove: boolean;
  decisions: Record<string, string>;
  decisionErrors: Record<string, string>;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
}) {
  if (!output || typeof output !== "object" || !("ok" in output)) return null;
  const result = output as { ok: boolean; error?: string; data?: unknown };
  if (!result.ok) return <p className="text-sm text-destructive">{result.error}</p>;
  if (name === "propose_budget_plan" && result.data && typeof result.data === "object" && "plan" in result.data && "proposalId" in result.data) {
    const data = result.data as { proposalId: string; status: string; plan: BudgetPlan; warnings?: string[] };
    return (
      <PlanCard
        plan={data.plan}
        proposalId={data.proposalId}
        status={decisions[data.proposalId] ?? data.status}
        decisionError={decisionErrors[data.proposalId]}
        warnings={data.warnings ?? []}
        canApprove={canApprove}
        onDecide={onDecide}
      />
    );
  }
  if (name === "propose_budget_change" && result.data && typeof result.data === "object" && "proposalId" in result.data) {
    const proposal = result.data as { proposalId: string; fromCategory: string; toCategory: string; amountCents: number };
    return (
      <ProposalInlineCard
        proposalId={proposal.proposalId}
        fromCategory={proposal.fromCategory}
        toCategory={proposal.toCategory}
        amountCents={proposal.amountCents}
        status={decisions[proposal.proposalId] ?? "pending"}
      />
    );
  }
  if (name === "get_budget_status" && result.data && typeof result.data === "object" && "categories" in result.data) {
    const data = result.data as { categories: { category: string; display: string; status: string }[] };
    return <BudgetStatusCard categories={data.categories} />;
  }
  if (name === "query_transactions" && result.data && Array.isArray(result.data)) {
    const rows = result.data as { id: string; occurredOn: string; description: string; amountCents: number }[];
    return <TransactionsInlineCard rows={rows} />;
  }
  if (name === "forecast" && result.data && typeof result.data === "object" && "forecast" in result.data) {
    const data = result.data as { forecast: { forecastCents: number }[]; trend: { month: string; spend: number; income: number }[] };
    const total = data.forecast.reduce((sum, row) => sum + row.forecastCents, 0);
    return <ForecastInlineCard forecastTotal={fromCents(total)} trend={data.trend} />;
  }
  return null;
}