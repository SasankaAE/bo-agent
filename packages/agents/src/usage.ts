import type { AgentContext } from "./context";

export type TokenUsage = {
  name: string;
  inputTokens: number;
  outputTokens: number;
};

export async function recordUsage(ctx: AgentContext, usage: TokenUsage): Promise<void> {
  const inputTokens = Math.max(0, Math.floor(usage.inputTokens));
  const outputTokens = Math.max(0, Math.floor(usage.outputTokens));
  console.info("agent_usage", {
    tenantId: ctx.tenantId,
    name: usage.name,
    inputTokens,
    outputTokens,
  });
  if (!ctx.persistUsage) return;
  try {
    await ctx.persistUsage({ name: usage.name, inputTokens, outputTokens });
  } catch {
    console.error("usage_write_failed", { tenantId: ctx.tenantId, name: usage.name });
  }
}
