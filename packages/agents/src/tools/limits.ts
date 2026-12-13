import { agentLimits } from "../config";
import type { AgentContext } from "../context";

export function toolError(error: string) {
  return { ok: false as const, error };
}

const writeTools = new Set([
  "propose_budget_change",
  "propose_budget_plan",
  "categorize",
  "categorize_transactions",
  "save_intake_answers",
  "draft_budget_plan",
  "review_budget_plan",
  "run_intake_step",
]);

export async function reserveTool(ctx: AgentContext, toolName: string) {
  if (writeTools.has(toolName) && ctx.role === "viewer") {
    console.info("security_event", { tenantId: ctx.tenantId, tool: toolName, count: 1 });
    return toolError("Viewers can only read this workspace.");
  }
  const run = ctx.run;
  if (!run) return null;
  if (Date.now() - run.startedAt > agentLimits.timeoutMs) {
    return toolError("This run reached its time limit.");
  }
  const count = run.calls[toolName] ?? 0;
  const proposalTool = toolName === "propose_budget_change" || toolName === "propose_budget_plan";
  if (!proposalTool && count >= agentLimits.maxCallsPerTool) {
    return toolError("That tool was used too many times.");
  }
  run.calls[toolName] = count + 1;
  if (proposalTool) {
    if (run.proposals >= agentLimits.maxProposalsPerRun) {
      return toolError("This run already created its proposal limit.");
    }
  }
  return null;
}
