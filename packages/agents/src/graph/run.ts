import { Command, INTERRUPT, isInterrupted, type BaseCheckpointSaver } from "@langchain/langgraph";
import type { BudgetPlan, IntakeProfile, MemberRole } from "@bo/shared";
import type { AgentContext } from "../context";
import { agentLimits } from "../config";
import type { AgentStore } from "../store";
import { graphThreadId } from "./access";
import { compileBudgetGraph, type BudgetGraphState, type GraphDeps } from "./budget-graph";
import { checkpointSaver } from "./checkpointer";
import type { PlannerResult } from "../agents/planner";

export type BudgetTurn = {
  reply: string;
  status: "completed" | "awaiting_input" | "awaiting_approval" | "failed";
  interrupt: { type: string; questions?: unknown; summary?: string; proposalId?: string } | null;
  proposal: { proposalId: string; plan: BudgetPlan; warnings: string[] } | null;
};

export type BudgetRunInput = {
  tenantId: string;
  userId: string;
  role: MemberRole;
  today: string;
  chatThreadId: string;
  runId: string;
  store: AgentStore;
  text?: string;
  profile?: IntakeProfile;
  resume?: unknown;
  checkpointer?: BaseCheckpointSaver;
  applyProposal?: GraphDeps["applyProposal"];
  planBuilder?: (profile: IntakeProfile, errors: string[]) => Promise<PlannerResult>;
  completeObject?: AgentContext["completeObject"];
  run?: AgentContext["run"];
  signal?: AbortSignal;
  onNode?: (name: string) => void;
  recursionLimit?: number;
};

function asRecord(value: unknown): { type: string; questions?: unknown; summary?: string; proposalId?: string } | null {
  if (!value || typeof value !== "object" || !("type" in value)) return null;
  const record = value as { type?: unknown; questions?: unknown; summary?: unknown; proposalId?: unknown };
  const type = record.type;
  if (typeof type !== "string") return null;
  return {
    type,
    questions: record.questions,
    summary: typeof record.summary === "string" ? record.summary : undefined,
    proposalId: typeof record.proposalId === "string" ? record.proposalId : undefined,
  };
}

function isResumeMismatch(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if ("name" in error && error.name === "ZodError") return true;
  if ("cause" in error) return isResumeMismatch(error.cause);
  return false;
}

export async function pendingGraphInterrupt(input: {
  tenantId: string;
  chatThreadId: string;
  checkpointer?: BaseCheckpointSaver;
}): Promise<{ type: string; questions?: unknown; summary?: string; proposalId?: string } | null> {
  const graph = compileBudgetGraph(input.checkpointer ?? checkpointSaver());
  const snapshot = await graph.getState({ configurable: { thread_id: graphThreadId(input.tenantId, input.chatThreadId) } });
  return asRecord(snapshot.tasks.flatMap((task) => task.interrupts)[0]?.value);
}

export async function runBudgetGraph(input: BudgetRunInput): Promise<BudgetTurn> {
  const graph = compileBudgetGraph(input.checkpointer ?? checkpointSaver());
  const threadId = graphThreadId(input.tenantId, input.chatThreadId);
  const deps: GraphDeps = {
    tenantId: input.tenantId,
    userId: input.userId,
    role: input.role,
    today: input.today,
    threadId: input.chatThreadId,
    runId: input.runId,
    startedAt: input.run?.startedAt ?? Date.now(),
    store: input.store,
    completeObject: input.completeObject,
    run: input.run,
    applyProposal: input.applyProposal,
    planBuilder: input.planBuilder,
    onNode: input.onNode,
  };
  const config = {
    configurable: { thread_id: threadId, deps },
    recursionLimit: input.recursionLimit ?? agentLimits.graphRecursionLimit,
    signal: input.signal,
  };
  if (input.resume !== undefined) {
    const pending = await graph.getState(config);
    const waiting = pending.tasks.some((task) => task.interrupts.length > 0);
    if (!waiting) {
      return { reply: "That step was already answered.", status: "completed", interrupt: null, proposal: null };
    }
  }
  const command =
    input.resume !== undefined
      ? new Command({ resume: input.resume })
      : { text: input.text ?? "", ...(input.profile ? { profile: input.profile } : {}) };
  try {
    const values = await graph.invoke(command as Parameters<typeof graph.invoke>[0], config);
    const snapshot = await graph.getState(config);
    const state = snapshot.values as BudgetGraphState;
    const raw = isInterrupted(values) ? values[INTERRUPT][0]?.value : snapshot.tasks.flatMap((task) => task.interrupts)[0]?.value;
    const interrupt = asRecord(raw);
    const proposal =
      state.proposalId && state.planDraft
        ? { proposalId: state.proposalId, plan: state.planDraft, warnings: state.warnings }
        : null;
    if (interrupt?.type === "ask_user" || interrupt?.type === "confirm_intake") {
      return { reply: state.reply || "I need a few answers before drafting a plan.", status: "awaiting_input", interrupt, proposal };
    }
    if (interrupt?.type === "approve_plan") {
      return { reply: state.reply || "Here is a plan to approve.", status: "awaiting_approval", interrupt, proposal };
    }
    return { reply: state.reply || "I can help with this workspace's budget.", status: "completed", interrupt: null, proposal };
  } catch (error) {
    if (isResumeMismatch(error)) {
      return { reply: "That answer does not match the open question.", status: "failed", interrupt: null, proposal: null };
    }
    throw error;
  }
}
