import type { AgentContext } from "./context";

export type TokenUsage = {
  name: string;
  inputTokens: number;
  outputTokens: number;
};

export function recordUsage(ctx: AgentContext, usage: TokenUsage): void {
  console.info("agent_usage", {
    tenantId: ctx.tenantId,
    name: usage.name,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  });
}
