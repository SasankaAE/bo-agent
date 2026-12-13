"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { askUserInputSchema, askUserResultSchema, fromCents, toCents, validateAskUserResult, type AskUserInput, type BudgetPlan } from "@bo/shared";
import { applyProposal, decideProposal } from "@/actions/proposals";
import { Button } from "@/components/ui/button";

const prompts = ["Help me build my first budget", "Import my transactions and find savings", "Forecast this month"];

const toolLabels: Record<string, string> = {
  ask_user: "Asking a question",
  query_transactions: "Looking up transactions",
  get_budget_status: "Analyzing spend by category",
  forecast: "Forecasting the month",
  suggest_reallocation: "Checking reallocation",
  categorize_transactions: "Suggesting categories",
  categorize: "Suggesting categories",
  propose_budget_change: "Preparing a proposal",
  get_intake_profile: "Reading your answers",
  save_intake_answers: "Saving your answers",
  run_intake_step: "Choosing the next question",
  draft_budget_plan: "Drafting your plan",
  review_budget_plan: "Reviewing your plan",
  propose_budget_plan: "Preparing your plan",
};

export function ChatScreen({
  conversationId,
  initialMessages,
  history,
  canApprove,
}: {
  conversationId: string;
  initialMessages: UIMessage[];
  history: { id: string; summary: string }[];
  canApprove: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const { messages, sendMessage, addToolOutput, status, stop, error, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const busy = status === "submitted" || status === "streaming";

  async function decide(id: string, decision: "approve" | "reject") {
    const result = decision === "approve" ? await applyProposal(id) : await decideProposal(id, "reject");
    if (!result.ok) {
      setDecisions((current) => ({ ...current, [id]: result.error.message }));
      return;
    }
    setDecisions((current) => ({ ...current, [id]: result.data.status }));
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
      <aside className="space-y-3">
        <h2 className="text-sm font-medium">Conversations</h2>
        <ul className="space-y-2 text-sm">
          {history.length === 0 ? <li className="text-muted-foreground">No earlier chats.</li> : null}
          {history.map((item) => (
            <li key={item.id}>
              <Link className="text-primary" href={`/app/chat?id=${item.id}`}>
                {item.summary || "Chat"}
              </Link>
            </li>
          ))}
        </ul>
      </aside>
      <div className="min-w-0 space-y-4">
        <h1 className="text-3xl font-semibold">Budget chat</h1>
        {messages.length === 0 ? (
          <div className="flex flex-wrap gap-2">
            {prompts.map((prompt) => (
              <Button key={prompt} type="button" variant="outline" onClick={() => void sendMessage({ text: prompt })}>
                {prompt}
              </Button>
            ))}
          </div>
        ) : null}
        <ol className="space-y-4" aria-live="polite">
          {messages.map((message) => (
            <li key={message.id} className="rounded-lg border border-border p-4">
              <p className="text-xs uppercase text-muted-foreground">{message.role}</p>
              <MessageParts
                parts={message.parts}
                canApprove={canApprove}
                decisions={decisions}
                busy={busy}
                onDecide={decide}
                onAnswer={async (toolCallId, output) => {
                  await addToolOutput({ tool: "ask_user", toolCallId, output });
                  await sendMessage();
                }}
              />
            </li>
          ))}
        </ol>
        {error ? (
          <div className="space-y-2 text-sm text-destructive">
            <p>{error.message}</p>
            {error.message.toLowerCase().includes("allowance") || error.message.toLowerCase().includes("quota") ? (
              <Link className="text-primary" href="/app/settings/billing">Upgrade</Link>
            ) : (
              <Button type="button" variant="outline" onClick={() => { clearError(); void regenerate(); }}>
                Retry
              </Button>
            )}
          </div>
        ) : null}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text || busy) return;
            setDraft("");
            void sendMessage({ text });
          }}
        >
          <label className="sr-only" htmlFor="chat-message">
            Message
          </label>
          <input
            id="chat-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3"
          />
          {busy ? (
            <Button type="button" variant="outline" onClick={() => stop()}>
              Stop
            </Button>
          ) : (
            <Button type="submit">Send</Button>
          )}
        </form>
      </div>
    </div>
  );
}

function MessageParts({
  parts,
  canApprove,
  decisions,
  busy,
  onDecide,
  onAnswer,
}: {
  parts: UIMessage["parts"];
  canApprove: boolean;
  decisions: Record<string, string>;
  busy: boolean;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
  onAnswer: (toolCallId: string, output: { skipped: boolean; answers: { id: string; value: string | number | string[] }[] }) => Promise<void>;
}) {
  return (
    <div className="mt-2 space-y-3 text-sm">
      {parts.map((part, index) => {
        if (part.type === "text") return <p key={index}>{part.text}</p>;
        if (part.type === "tool-ask_user" && "toolCallId" in part && "state" in part) {
          return (
            <AskUserPart
              key={part.toolCallId}
              part={{ toolCallId: part.toolCallId, state: part.state, input: "input" in part ? part.input : undefined }}
              busy={busy}
              onAnswer={onAnswer}
            />
          );
        }
        if (!part.type.startsWith("tool-")) return null;
        const name = part.type.slice("tool-".length);
        const state = "state" in part ? part.state : "";
        const output = "output" in part ? part.output : undefined;
        return (
          <div key={index}>
            <p className="text-muted-foreground">{toolLabels[name] ?? name}{state === "output-available" ? "" : "..."}</p>
            {state === "output-available" ? (
              <ToolResult name={name} output={output} canApprove={canApprove} decisions={decisions} onDecide={onDecide} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function AskUserPart({
  part,
  busy,
  onAnswer,
}: {
  part: { toolCallId: string; state: string; input?: unknown };
  busy: boolean;
  onAnswer: (toolCallId: string, output: { skipped: boolean; answers: { id: string; value: string | number | string[] }[] }) => Promise<void>;
}) {
  const parsed = askUserInputSchema.safeParse(part.input);
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const [problem, setProblem] = useState("");
  if (part.state === "output-available") return <p>Answer recorded.</p>;
  if (!parsed.success || part.state !== "input-available") return <p className="text-muted-foreground">Preparing questions...</p>;

  function submit(skipped: boolean) {
    const result = skipped
      ? { skipped: true, answers: [] }
      : {
          skipped: false,
          answers: parsed.success
            ? parsed.data.questions.map((question) => ({ id: question.id, value: answerValue(question, values[question.id]) }))
            : [],
        };
    const checked = askUserResultSchema.safeParse(result);
    if (!parsed.success || !checked.success || !validateAskUserResult(parsed.data, checked.data).ok) {
      setProblem("Check the answers and try again.");
      return;
    }
    setProblem("");
    void onAnswer(part.toolCallId, checked.data);
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      {parsed.data.questions.map((question) => (
        <fieldset key={question.id} className="space-y-2">
          <legend>{question.prompt}</legend>
          <QuestionControl
            question={question}
            value={values[question.id]}
            onChange={(value) => setValues((current) => ({ ...current, [question.id]: value }))}
          />
        </fieldset>
      ))}
      {problem ? <p className="text-destructive">{problem}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>Submit</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => submit(true)}>
          Skip
        </Button>
      </div>
    </form>
  );
}

function answerValue(question: AskUserInput["questions"][number], raw: string | string[] | undefined): string | number | string[] {
  if (question.type === "multi") return Array.isArray(raw) ? raw : [];
  if (question.type === "number") return Number(raw ?? "");
  if (question.type === "currency") {
    const text = typeof raw === "string" ? raw : "";
    if (text.trim() === "0" || text.trim() === "0.00") return 0;
    return toCents(text) ?? Number.NaN;
  }
  return typeof raw === "string" ? raw : "";
}

function QuestionControl({
  question,
  value,
  onChange,
}: {
  question: AskUserInput["questions"][number];
  value: string | string[] | undefined;
  onChange: (value: string | string[]) => void;
}) {
  if (question.type === "single") {
    return (
      <div className="flex flex-wrap gap-2">
        {(question.options ?? []).map((option) => (
          <Button key={option} type="button" variant={value === option ? "default" : "outline"} onClick={() => onChange(option)}>
            {option}
          </Button>
        ))}
      </div>
    );
  }
  if (question.type === "multi") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="flex flex-wrap gap-2">
        {(question.options ?? []).map((option) => (
          <Button
            key={option}
            type="button"
            variant={selected.includes(option) ? "default" : "outline"}
            onClick={() => onChange(selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option])}
          >
            {option}
          </Button>
        ))}
      </div>
    );
  }
  if (question.type === "date") {
    return (
      <input
        type="date"
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-md border border-input bg-background px-3"
      />
    );
  }
  return (
    <input
      inputMode={question.type === "text" ? "text" : "decimal"}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full max-w-xs rounded-md border border-input bg-background px-3"
    />
  );
}

function ToolResult({
  name,
  output,
  canApprove,
  decisions,
  onDecide,
}: {
  name: string;
  output: unknown;
  canApprove: boolean;
  decisions: Record<string, string>;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
}) {
  if (!output || typeof output !== "object" || !("ok" in output)) return null;
  const result = output as { ok: boolean; error?: string; data?: unknown };
  if (!result.ok) return <p>{result.error}</p>;
  if (name === "propose_budget_plan" && result.data && typeof result.data === "object" && "plan" in result.data && "proposalId" in result.data) {
    const data = result.data as { proposalId: string; status: string; plan: BudgetPlan; warnings?: string[] };
    return <PlanCard plan={data.plan} proposalId={data.proposalId} status={decisions[data.proposalId] ?? data.status} warnings={data.warnings ?? []} canApprove={canApprove} onDecide={onDecide} />;
  }
  if (name === "propose_budget_change" && result.data && typeof result.data === "object" && "proposalId" in result.data) {
    const proposal = result.data as { proposalId: string; fromCategory: string; toCategory: string; amountCents: number };
    const status = decisions[proposal.proposalId] ?? "pending";
    return (
      <div className="rounded-md border border-border p-3">
        <p>Pending approval</p>
        <p>
          Move {fromCents(proposal.amountCents)} from {proposal.fromCategory} to {proposal.toCategory}.
        </p>
        <p>Status: {status}</p>
        <Link className="text-primary" href={`/app/proposals?id=${proposal.proposalId}`}>
          View this proposal
        </Link>
      </div>
    );
  }
  if (name === "get_budget_status" && result.data && typeof result.data === "object" && "categories" in result.data) {
    const data = result.data as { categories: { category: string; display: string; status: string }[] };
    return (
      <table className="w-full text-left">
        <caption className="sr-only">Budget status</caption>
        <tbody>
          {data.categories.map((row) => (
            <tr key={row.category}>
              <td className="py-1">{row.display}</td>
              <td>{row.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return null;
}

function PlanCard({
  plan,
  proposalId,
  status,
  warnings,
  canApprove,
  onDecide,
}: {
  plan: BudgetPlan;
  proposalId: string;
  status: string;
  warnings: string[];
  canApprove: boolean;
  onDecide: (id: string, decision: "approve" | "reject") => Promise<void>;
}) {
  const total = plan.lines.reduce((sum, line) => sum + line.amount, 0);
  const pending = status === "pending";
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">{plan.name}</h2>
        <p>{pending ? "Pending approval" : `Status: ${status}`}</p>
      </div>
      <p className="text-muted-foreground">
        {plan.currency} · {plan.periodStart} to {plan.periodEnd}
      </p>
      <table className="w-full text-left">
        <caption className="sr-only">Draft budget</caption>
        <thead>
          <tr className="text-muted-foreground">
            <th className="py-1">Category</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {plan.lines.map((line) => (
            <tr key={line.category} className="border-t border-border">
              <td className="py-1">{line.category}{line.locked ? " (locked)" : ""}</td>
              <td>{fromCents(line.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Total {fromCents(total)}</p>
      <p>Savings goal {fromCents(plan.savingsGoal)}</p>
      {plan.assumptions.length > 0 ? <p className="text-muted-foreground">{plan.assumptions.join(" ")}</p> : null}
      {warnings.map((warning) => <p key={warning}>{warning}</p>)}
      {pending && canApprove ? (
        <div className="flex gap-2">
          <Button type="button" onClick={() => void onDecide(proposalId, "approve")}>Approve</Button>
          <Button type="button" variant="outline" onClick={() => void onDecide(proposalId, "reject")}>Reject</Button>
        </div>
      ) : null}
      {status === "applied" ? <Link className="text-primary" href="/app">View dashboard</Link> : null}
    </div>
  );
}
