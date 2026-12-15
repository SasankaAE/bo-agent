import { agentEngine, guardOutput, type AgentStore } from "@bo/agents";
import {
  confirmQuestion,
  pendingGraphInterrupt,
  resumeAllowed,
  resumeFromAskUser,
  runBudgetGraph,
  type BudgetTurn,
} from "@bo/agents/graph";
import { createUIMessageStream, createUIMessageStreamResponse, type UIMessage } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@bo/db/types";
import { chatTiming } from "@/lib/chat/timing";

type Client = SupabaseClient<Database>;

const nodeLabels: Record<string, string> = {
  prepare: "Checking what we already know...",
  planner: "Building your plan...",
  validate: "Checking the plan...",
  repair: "Adjusting the plan...",
  reviewer: "Reviewing the plan...",
  propose: "Preparing a proposal...",
  apply: "Saving the approved budget...",
};

export function latestAskUserOutput(messages: UIMessage[]): unknown | null {
  const last = [...messages].reverse().find((message) => message.role === "assistant");
  if (!last) return null;
  for (const part of last.parts) {
    if (part.type === "tool-ask_user" && "state" in part && part.state === "output-available" && "output" in part) {
      return part.output;
    }
  }
  return null;
}

export function partsForTurn(turn: BudgetTurn, runId: string): UIMessage["parts"] {
  const parts: UIMessage["parts"] = [];
  if (turn.reply) parts.push({ type: "text", text: guardOutput(turn.reply, 0) });
  if (turn.interrupt?.type === "ask_user" || turn.interrupt?.type === "confirm_intake") {
    const input =
      turn.interrupt.type === "confirm_intake"
        ? confirmQuestion(turn.interrupt.summary ?? "Confirm this intake before a plan is drafted?")
        : turn.interrupt.questions;
    parts.push({
      type: "tool-ask_user",
      toolCallId: `ask-${runId}`,
      state: "input-available",
      input,
    });
  }
  if (turn.proposal && (turn.status === "awaiting_approval" || turn.status === "completed")) {
    parts.push({
      type: "tool-propose_budget_plan",
      toolCallId: `plan-${turn.proposal.proposalId}`,
      state: "output-available",
      input: { plan: turn.proposal.plan },
      output: {
        ok: true,
        data: {
          proposalId: turn.proposal.proposalId,
          status: "pending",
          kind: "create_budget",
          plan: turn.proposal.plan,
          warnings: turn.proposal.warnings,
        },
      },
    });
  }
  return parts;
}

export async function graphChatResponse(input: {
  messages: UIMessage[];
  tenantId: string;
  userId: string;
  role: "owner" | "admin" | "member" | "viewer";
  threadId: string;
  runId: string;
  store: AgentStore;
  supabase: Client;
  started: number;
  signal: AbortSignal;
}): Promise<Response> {
  const pending = await pendingGraphInterrupt({ tenantId: input.tenantId, chatThreadId: input.threadId });
  const toolOutput = latestAskUserOutput(input.messages);
  let resume: unknown;
  if (pending && toolOutput !== null) {
    resume = resumeFromAskUser(pending.type, toolOutput);
    const allowed = resumeAllowed(pending.type, input.role, resume);
    if (!allowed.ok) {
      return Response.json({ error: allowed.error }, { status: 403 });
    }
  } else if (pending && toolOutput === null) {
    return Response.json({ error: "Answer the open question before sending a new message." }, { status: 409 });
  }

  const lastUser = [...input.messages].reverse().find((message) => message.role === "user");
  const text = lastUser
    ? lastUser.parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
    : "";
  let turn: BudgetTurn | null = null;
  const stream = createUIMessageStream({
    originalMessages: input.messages,
    execute: async ({ writer }) => {
      writer.write({ type: "start", messageId: input.runId });
      writer.write({ type: "start-step" });
      const write = writer.write as (part: { type: "data-status"; id: string; data: { label: string }; transient: true }) => void;
      turn = await runBudgetGraph({
        tenantId: input.tenantId,
        userId: input.userId,
        role: input.role,
        today: new Date().toISOString().slice(0, 10),
        chatThreadId: input.threadId,
        runId: input.runId,
        store: input.store,
        text,
        resume,
        signal: input.signal,
        onNode: (name) => {
          const label = nodeLabels[name];
          if (label) write({ type: "data-status", id: name, data: { label }, transient: true });
        },
        applyProposal: async (proposalId) => {
          const result = await input.supabase.rpc("apply_create_budget", { _proposal_id: proposalId });
          return result.error ? { ok: false, error: result.error.message } : { ok: true };
        },
      });
      for (const part of partsForTurn(turn, input.runId)) {
        if (part.type === "text") {
          writer.write({ type: "text-start", id: "text" });
          writer.write({ type: "text-delta", id: "text", delta: part.text });
          writer.write({ type: "text-end", id: "text" });
        } else if (part.type === "tool-ask_user" && part.state === "input-available") {
          writer.write({ type: "tool-input-available", toolCallId: part.toolCallId, toolName: "ask_user", input: part.input });
        } else if (part.type === "tool-propose_budget_plan" && "output" in part) {
          writer.write({
            type: "tool-input-available",
            toolCallId: part.toolCallId,
            toolName: "propose_budget_plan",
            input: "input" in part ? part.input : {},
          });
          writer.write({ type: "tool-output-available", toolCallId: part.toolCallId, output: part.output });
        }
      }
      writer.write({ type: "finish-step" });
      writer.write({ type: "finish", finishReason: "stop" });
    },
    onError: () => "The analyst could not finish that reply. Try again.",
    onFinish: async ({ isAborted }) => {
      const status = isAborted
        ? "aborted"
        : turn?.status === "awaiting_input"
          ? "awaiting_input"
          : turn?.status === "awaiting_approval"
            ? "awaiting_approval"
            : turn?.status === "failed"
              ? "failed"
              : "completed";
      await input.store.updateRun(input.runId, { inputTokens: 0, outputTokens: 0, status });
      chatTiming("finish", { ms: Date.now() - input.started, tenantId: input.tenantId, runId: input.runId, aborted: isAborted });
      if (isAborted || !turn) return;
      if (text) await input.store.insertMessage(input.runId, "user", guardOutput(text, 0), { threadId: input.threadId });
      const parts = partsForTurn(turn, input.runId);
      const reply = turn.reply || "Working on the budget.";
      await input.store.insertMessage(input.runId, "assistant", guardOutput(reply, 0), {
        threadId: input.threadId,
        parts,
      });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

export function langGraphEnabled(): boolean {
  return agentEngine() === "langgraph";
}
