import { createHash } from "node:crypto";
import type { RunnableConfig } from "@langchain/core/runnables";
import { Annotation, END, interrupt, MemorySaver, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import {
  budgetPlanSchema,
  canInvite,
  canWrite,
  completeness,
  fromCents,
  mergeIntake,
  validateAskUserResult,
  validateBudgetPlan,
  askUserResultSchema,
  type AskUserInput,
  type BudgetPlan,
  type IntakeProfile,
} from "@bo/shared";
import { runPlanner, type PlannerResult } from "../agents/planner";
import { runReviewer } from "../agents/reviewer";
import { agentLimits } from "../config";
import type { AgentContext } from "../context";
import { guardOutput, sanitizeUntrusted } from "../guard";
import { profileFromAnswers } from "../intake-answers";
import type { AgentStore } from "../store";
import { answersToProfile, confirmResumeSchema, decisionResumeSchema, questionsFor } from "./resume";
import { classifyRoute, type GraphRoute } from "./route";

export type GraphDeps = {
  tenantId: string;
  userId: string;
  role: AgentContext["role"];
  today: string;
  threadId: string;
  runId: string;
  startedAt: number;
  store: AgentStore;
  completeObject?: AgentContext["completeObject"];
  run?: AgentContext["run"];
  applyProposal?: (proposalId: string) => Promise<{ ok: boolean; error?: string }>;
  planBuilder?: (profile: IntakeProfile, errors: string[]) => Promise<PlannerResult>;
  onNode?: (name: string) => void;
};

const GraphAnnotation = Annotation.Root({
  text: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  messages: Annotation<string[]>({
    reducer: (left, right) => left.concat(right).slice(-8),
    default: () => [],
  }),
  intent: Annotation<GraphRoute | "">({ reducer: (_left, right) => right, default: () => "" }),
  profile: Annotation<IntakeProfile>({ reducer: (_left, right) => right, default: () => ({}) }),
  intakeProfileId: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  pendingQuestions: Annotation<AskUserInput | null>({ reducer: (_left, right) => right, default: () => null }),
  phase: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  resume: Annotation<Record<string, unknown> | null>({ reducer: (_left, right) => right, default: () => null }),
  planDraft: Annotation<BudgetPlan | null>({ reducer: (_left, right) => right, default: () => null }),
  validationOk: Annotation<boolean>({ reducer: (_left, right) => right, default: () => false }),
  validationErrors: Annotation<string[]>({ reducer: (_left, right) => right, default: () => [] }),
  warnings: Annotation<string[]>({ reducer: (_left, right) => right, default: () => [] }),
  repairCount: Annotation<number>({ reducer: (_left, right) => right, default: () => 0 }),
  revisionCount: Annotation<number>({ reducer: (_left, right) => right, default: () => 0 }),
  proposalId: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  proposalKey: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  supersededId: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  decision: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  edits: Annotation<{ category: string; amount: number }[]>({ reducer: (_left, right) => right, default: () => [] }),
  rejection: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  reply: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
  halt: Annotation<boolean>({ reducer: (_left, right) => right, default: () => false }),
  runId: Annotation<string>({ reducer: (_left, right) => right, default: () => "" }),
});

export type BudgetGraphState = typeof GraphAnnotation.State;

function depsOf(config: RunnableConfig): GraphDeps {
  const deps = config.configurable?.deps;
  if (!deps || typeof deps !== "object") throw new Error("Graph context is missing.");
  return deps as GraphDeps;
}

function trace(name: string, config: RunnableConfig): () => void {
  const deps = depsOf(config);
  const started = Date.now();
  deps.onNode?.(name);
  return () => {
    console.info(JSON.stringify({ event: "graph_node", node: name, ms: Date.now() - started, tenantId: deps.tenantId, runId: deps.runId }));
  };
}

function agentContext(deps: GraphDeps): AgentContext {
  return {
    tenantId: deps.tenantId,
    userId: deps.userId,
    role: deps.role,
    today: deps.today,
    threadId: deps.threadId,
    runId: deps.runId,
    db: deps.store,
    completeObject: deps.completeObject,
    run: deps.run,
  };
}

function planHash(plan: BudgetPlan): string {
  const body = plan.lines.map((line) => `${line.category}:${line.amount}`).join("|");
  return createHash("sha256").update(body).digest("hex").slice(0, 32);
}

function riskOf(plan: BudgetPlan | null): "low" | "medium" | "high" {
  const count = plan?.lines.length ?? 0;
  if (count >= 8) return "high";
  if (count >= 4) return "medium";
  return "low";
}

function intakeSummary(profile: IntakeProfile): string {
  const income = profile.incomeSources?.[0];
  const amount = typeof income?.amount === "number" ? fromCents(income.amount) : "";
  return [
    profile.currency ? `Currency ${profile.currency}` : "",
    profile.period ? `Period ${profile.period}` : "",
    income?.label ? `Income ${income.label} ${amount}`.trim() : "",
    profile.constraints?.savingsTargetPct !== undefined ? `Savings ${profile.constraints.savingsTargetPct}%` : "",
  ]
    .filter(Boolean)
    .join(". ")
    .slice(0, 500);
}

async function routeNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("route", config);
  try {
    const deps = depsOf(config);
    const route = classifyRoute(state.text);
    const blocked = deps.role === "viewer" && (route === "build_budget" || route === "edit_budget" || route === "categorize");
    const note = sanitizeUntrusted(state.text, 200).text;
    return {
      intent: blocked ? ("out_of_scope" as const) : route,
      halt: false,
      repairCount: 0,
      decision: "",
      reply: blocked ? "Viewers can only read this workspace." : "",
      messages: note ? [note] : [],
      runId: deps.runId,
    };
  } finally {
    done();
  }
}

async function prepareNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("prepare", config);
  try {
    const deps = depsOf(config);
    let profile = state.profile;
    let intakeProfileId = state.intakeProfileId;
    if (!profile.currency && !profile.period && !profile.incomeSources?.length) {
      const stored = await deps.store.getIntake();
      if (stored) {
        profile = stored.data;
        intakeProfileId = stored.id;
      }
    }
    const questions = questionsFor(profile);
    if (questions) return { profile, intakeProfileId, pendingQuestions: questions, phase: "ask", halt: false };
    if (profile.intakeConfirmed !== true) return { profile, intakeProfileId, pendingQuestions: null, phase: "confirm", halt: false };
    return { profile, intakeProfileId, pendingQuestions: null, phase: "plan", halt: false };
  } finally {
    done();
  }
}

function askUserNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("ask_user", config);
  try {
    if (!state.pendingQuestions) return { phase: "plan" };
    const resume = interrupt({ type: "ask_user", questions: state.pendingQuestions }, { responseSchema: askUserResultSchema });
    return { resume: resume as Record<string, unknown> };
  } finally {
    done();
  }
}

async function saveAnswersNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("save_answers", config);
  try {
    const deps = depsOf(config);
    const questions = state.pendingQuestions;
    const parsed = askUserResultSchema.safeParse(state.resume);
    if (!questions || !parsed.success) return { halt: true, reply: "Those answers do not match the questions." };
    const checked = validateAskUserResult(questions, parsed.data);
    if (!checked.ok) return { halt: true, reply: checked.error };
    if (parsed.data.skipped) return { halt: true, reply: "Tell me when you want to continue." };
    const patch = answersToProfile(parsed.data);
    if (!patch.ok) return { halt: false, reply: patch.error, resume: null };
    const profile = mergeIntake(state.profile, patch.profile);
    const ready = completeness(profile);
    const saved = await deps.store.saveIntake(profile, ready.complete ? "complete" : "draft");
    return { profile: saved.data, intakeProfileId: saved.id, resume: null, pendingQuestions: null, halt: false };
  } finally {
    done();
  }
}

function confirmNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("confirm_intake", config);
  try {
    const resume = interrupt(
      { type: "confirm_intake", summary: intakeSummary(state.profile) },
      { responseSchema: confirmResumeSchema },
    );
    return { resume: resume as Record<string, unknown> };
  } finally {
    done();
  }
}

async function applyConfirmNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("apply_confirm", config);
  try {
    const deps = depsOf(config);
    const parsed = confirmResumeSchema.safeParse(state.resume);
    if (!parsed.success || !parsed.data.confirmed) return { halt: true, reply: "Nothing was drafted. Tell me what to change." };
    let profile = mergeIntake(state.profile, { intakeConfirmed: true });
    if (parsed.data.edits) {
      const checked = profileFromAnswers(parsed.data.edits);
      if (!checked.ok) return { halt: true, reply: checked.error };
      profile = mergeIntake(profile, checked.profile);
    }
    const saved = await deps.store.saveIntake(profile, "complete");
    return { profile: saved.data, intakeProfileId: saved.id, halt: false, resume: null };
  } finally {
    done();
  }
}

async function plannerNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("planner", config);
  try {
    const deps = depsOf(config);
    if (Date.now() - deps.startedAt > agentLimits.timeoutMs) return { halt: true, reply: "This run reached its time limit." };
    const build = deps.planBuilder ?? ((profile: IntakeProfile, errors: string[]) => runPlanner(agentContext(deps), profile, errors));
    const drafted = await build(state.profile, state.validationErrors);
    if (!drafted.ok) return { planDraft: null, validationOk: false, validationErrors: drafted.errors, halt: false };
    return { planDraft: drafted.plan, validationErrors: [], halt: false };
  } finally {
    done();
  }
}

function validateNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("validate", config);
  try {
    if (state.halt) return {};
    if (!state.planDraft) {
      return { validationOk: false, validationErrors: state.validationErrors.length > 0 ? state.validationErrors : ["No plan"] };
    }
    const check = validateBudgetPlan(state.planDraft, state.profile);
    return { validationOk: check.ok, validationErrors: check.errors, warnings: check.warnings };
  } finally {
    done();
  }
}

function repairNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("repair", config);
  try {
    return { repairCount: state.repairCount + 1 };
  } finally {
    done();
  }
}

async function reviewerNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("reviewer", config);
  try {
    if (!state.planDraft) return {};
    const deps = depsOf(config);
    const check = validateBudgetPlan(state.planDraft, state.profile);
    await runReviewer(agentContext(deps), state.planDraft, check);
    return {};
  } finally {
    done();
  }
}

export async function proposeNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("propose", config);
  try {
    const deps = depsOf(config);
    if (!canWrite(deps.role)) return { halt: true, reply: "Viewers can only read this workspace." };
    if (!state.planDraft) return { halt: true, reply: "There is no plan to propose." };
    const key = `${deps.threadId}:${planHash(state.planDraft)}`;
    if (state.proposalId && state.proposalKey === key) return { halt: false };
    if (deps.run && deps.run.proposals >= agentLimits.maxProposalsPerRun) {
      return { halt: true, reply: "This run already created its proposal limit." };
    }
    const reasoning = sanitizeUntrusted(state.rejection || "Drafted from the confirmed intake.", 200).text || "Drafted from the confirmed intake.";
    const proposal = await deps.store.insertPlanProposal({
      after: state.planDraft,
      reasoning,
      idempotencyKey: key,
      threadId: deps.threadId,
      runId: deps.runId,
      supersedesId: state.supersededId || undefined,
    });
    if (deps.run) deps.run.proposals += 1;
    await deps.store.recordAgentAudit("action_proposals", proposal.id, { lines: state.planDraft.lines.length }, "propose_budget_plan");
    return { proposalId: proposal.id, proposalKey: key, halt: false };
  } finally {
    done();
  }
}

function awaitApprovalNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("await_approval", config);
  try {
    const resume = interrupt(
      {
        type: "approve_plan",
        proposalId: state.proposalId,
        risk: riskOf(state.planDraft),
        planSummary: {
          name: state.planDraft?.name ?? "Budget",
          currency: state.planDraft?.currency ?? "",
          lineCount: state.planDraft?.lines.length ?? 0,
        },
      },
      { responseSchema: decisionResumeSchema },
    );
    return { resume: resume as Record<string, unknown> };
  } finally {
    done();
  }
}

function applyDecisionNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("apply_decision", config);
  try {
    const deps = depsOf(config);
    const parsed = decisionResumeSchema.safeParse(state.resume);
    if (!parsed.success) return { halt: true, reply: "That decision was not valid." };
    if (parsed.data.decision === "expired") return { halt: true, decision: "expired", reply: "That proposal expired." };
    if (parsed.data.decision === "reject") {
      if (state.revisionCount >= agentLimits.maxPlanRevisions) {
        return { halt: true, reply: "This plan has been revised three times. Start a new chat to try again." };
      }
      return { halt: false, decision: "reject", rejection: parsed.data.reason ?? "", revisionCount: state.revisionCount + 1 };
    }
    if (!canInvite(deps.role)) return { halt: true, reply: "Only owners and admins can decide a proposal." };
    if (parsed.data.decision === "edit") return { halt: false, decision: "edit", edits: parsed.data.edits ?? [] };
    return { halt: false, decision: "approve" };
  } finally {
    done();
  }
}

function validateEditsNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("validate_edits", config);
  try {
    if (!state.planDraft) return { halt: true, validationOk: false, reply: "There is no plan to edit." };
    const lines = state.planDraft.lines.map((line) => {
      const edit = state.edits.find((item) => item.category === line.category);
      return edit ? { ...line, amount: edit.amount } : line;
    });
    const parsed = budgetPlanSchema.safeParse({ ...state.planDraft, lines });
    if (!parsed.success) return { halt: true, validationOk: false, reply: "Those edits are not a valid plan." };
    const check = validateBudgetPlan(parsed.data, state.profile);
    if (!check.ok) return { halt: true, validationOk: false, validationErrors: check.errors, reply: "Those edits do not balance. Nothing was saved." };
    return { planDraft: parsed.data, validationOk: true, warnings: check.warnings, halt: false };
  } finally {
    done();
  }
}

async function applyNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("apply", config);
  try {
    const deps = depsOf(config);
    if (!canInvite(deps.role)) return { halt: true, reply: "Only owners and admins can decide a proposal." };
    if (!state.proposalId) return { halt: true, reply: "That proposal was not found." };
    if (deps.applyProposal) {
      const result = await deps.applyProposal(state.proposalId);
      if (!result.ok) return { halt: true, reply: "The proposal could not be updated." };
    }
    return { halt: false, reply: "Your budget is active. Want to import transactions next?" };
  } finally {
    done();
  }
}

async function reviseNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("revise", config);
  try {
    const deps = depsOf(config);
    if (state.proposalId) {
      await deps.store.recordAgentAudit("action_proposals", state.proposalId, { superseded: 1 }, "revise_plan");
    }
    return { supersededId: state.proposalId, proposalId: "", proposalKey: "", planDraft: null, decision: "", halt: false };
  } finally {
    done();
  }
}

async function analyzeNode(_state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("analyze", config);
  try {
    const deps = depsOf(config);
    const budgets = await deps.store.listBudgets();
    return {
      halt: false,
      reply: budgets.length === 0 ? "There is no active budget to read yet." : "I can read this workspace. I have not changed the budget.",
    };
  } finally {
    done();
  }
}

async function categorizeNode(_state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("categorize", config);
  try {
    const deps = depsOf(config);
    const rows = await deps.store.listUncategorized(agentLimits.maxRows);
    return { halt: false, reply: `There are ${rows.length} transactions without a category. I have not changed them.` };
  } finally {
    done();
  }
}

function editNode(_state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("edit", config);
  try {
    return { halt: false, reply: "Tell me the line to change on an approved plan. I have not changed the budget." };
  } finally {
    done();
  }
}

function respondNode(state: BudgetGraphState, config: RunnableConfig) {
  const done = trace("respond", config);
  try {
    if (state.reply) return { reply: guardOutput(state.reply, 0) };
    if (state.intent === "small_talk") return { reply: guardOutput("Tell me when you want to build a budget.", 0) };
    if (state.validationErrors.length > 0) return { reply: guardOutput("I could not produce a valid plan. Adjust the answers and try again.", 0) };
    return { reply: guardOutput("I can help with this workspace's budget.", 0) };
  } finally {
    done();
  }
}

function whenHalt<T extends string>(state: BudgetGraphState, next: T): T | typeof END {
  return state.halt ? END : next;
}

export function compileBudgetGraph(checkpointer: BaseCheckpointSaver = new MemorySaver()) {
  return new StateGraph(GraphAnnotation)
    .addNode("route", routeNode)
    .addNode("prepare", prepareNode)
    .addNode("ask_user", askUserNode)
    .addNode("save_answers", saveAnswersNode)
    .addNode("confirm_intake", confirmNode)
    .addNode("apply_confirm", applyConfirmNode)
    .addNode("planner", plannerNode)
    .addNode("validate", validateNode)
    .addNode("repair", repairNode)
    .addNode("reviewer", reviewerNode)
    .addNode("propose", proposeNode)
    .addNode("await_approval", awaitApprovalNode)
    .addNode("apply_decision", applyDecisionNode)
    .addNode("validate_edits", validateEditsNode)
    .addNode("apply", applyNode)
    .addNode("revise", reviseNode)
    .addNode("analyze", analyzeNode)
    .addNode("categorize", categorizeNode)
    .addNode("edit", editNode)
    .addNode("respond", respondNode)
    .addEdge(START, "route")
    .addConditionalEdges("route", (state) => {
      if (state.halt) return END;
      if (state.intent === "build_budget") return "prepare";
      if (state.intent === "analyze") return "analyze";
      if (state.intent === "categorize") return "categorize";
      if (state.intent === "edit_budget") return "edit";
      return "respond";
    })
    .addConditionalEdges("prepare", (state) => {
      if (state.halt) return END;
      if (state.phase === "ask") return "ask_user";
      if (state.phase === "confirm") return "confirm_intake";
      return "planner";
    })
    .addEdge("ask_user", "save_answers")
    .addConditionalEdges("save_answers", (state) => whenHalt(state, "prepare"))
    .addEdge("confirm_intake", "apply_confirm")
    .addConditionalEdges("apply_confirm", (state) => whenHalt(state, "planner"))
    .addConditionalEdges("planner", (state) => whenHalt(state, "validate"))
    .addConditionalEdges("validate", (state) => {
      if (state.halt) return "respond";
      if (state.validationOk) return "reviewer";
      if (state.repairCount < agentLimits.maxRepairAttempts) return "repair";
      return "respond";
    })
    .addEdge("repair", "planner")
    .addEdge("reviewer", "propose")
    .addConditionalEdges("propose", (state) => (state.halt ? "respond" : "await_approval"))
    .addEdge("await_approval", "apply_decision")
    .addConditionalEdges("apply_decision", (state) => {
      if (state.halt) return "respond";
      if (state.decision === "approve") return "apply";
      if (state.decision === "edit") return "validate_edits";
      if (state.decision === "reject") return "revise";
      return "respond";
    })
    .addConditionalEdges("validate_edits", (state) => (state.halt || !state.validationOk ? "respond" : "apply"))
    .addEdge("apply", "respond")
    .addConditionalEdges("revise", (state) => whenHalt(state, "planner"))
    .addEdge("analyze", "respond")
    .addEdge("categorize", "respond")
    .addEdge("edit", "respond")
    .addEdge("respond", END)
    .compile({ checkpointer });
}

export function budgetGraphMermaid(): Promise<string> {
  return compileBudgetGraph().getGraphAsync().then((graph) => graph.drawMermaid());
}
