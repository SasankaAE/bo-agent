"use client";

import { useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { fromCents } from "@bo/shared";
import { Button } from "@/components/ui/button";

const prompts = ["Where am I overspending?", "Forecast this month", "How could I rebalance my budget?"];

const toolLabels: Record<string, string> = {
  query_transactions: "Looking up transactions",
  get_budget_status: "Analyzing spend by category",
  forecast: "Forecasting the month",
  suggest_reallocation: "Checking reallocation",
  categorize: "Suggesting categories",
  propose_budget_change: "Preparing a proposal",
};

export function ChatScreen({
  conversationId,
  initialMessages,
  history,
}: {
  conversationId: string;
  initialMessages: UIMessage[];
  history: { id: string; summary: string }[];
}) {
  const [draft, setDraft] = useState("");
  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const busy = status === "submitted" || status === "streaming";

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
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold">Analyst</h1>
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
              <MessageParts parts={message.parts} />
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
            className="h-10 flex-1 rounded-md border border-input bg-background px-3"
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

function MessageParts({ parts }: { parts: UIMessage["parts"] }) {
  return (
    <div className="mt-2 space-y-3 text-sm">
      {parts.map((part, index) => {
        if (part.type === "text") return <p key={index}>{part.text}</p>;
        if (!part.type.startsWith("tool-")) return null;
        const name = part.type.slice("tool-".length);
        const state = "state" in part ? part.state : "";
        const output = "output" in part ? part.output : undefined;
        return (
          <div key={index}>
            <p className="text-muted-foreground">{toolLabels[name] ?? name}{state === "output-available" ? "" : "..."}</p>
            {state === "output-available" ? <ToolResult name={name} output={output} /> : null}
          </div>
        );
      })}
    </div>
  );
}

function ToolResult({ name, output }: { name: string; output: unknown }) {
  if (!output || typeof output !== "object" || !("ok" in output)) return null;
  const result = output as { ok: boolean; error?: string; data?: unknown };
  if (!result.ok) return <p>{result.error}</p>;
  if (name === "propose_budget_change" && result.data && typeof result.data === "object" && "proposalId" in result.data) {
    const proposal = result.data as { proposalId: string; fromCategory: string; toCategory: string; amountCents: number };
    return (
      <div className="rounded-md border border-border p-3">
        <p>Pending approval</p>
        <p>
          Move {fromCents(proposal.amountCents)} from {proposal.fromCategory} to {proposal.toCategory}.
        </p>
        <p>Status: pending</p>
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
