import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, Output, streamText, stepCountIs, tool, convertToModelMessages, type UIMessage } from "ai";
import { agentLimits, anthropicModelId } from "./config";
import type { ObjectRequest } from "./context";
import { chatSystemPrompt } from "./prompts/chat";
import { createChatTools } from "./tools/finance-tools";
import { recordUsage } from "./usage";
import type { AgentContext } from "./context";

function anthropic() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  return createAnthropic({ apiKey })(anthropicModelId());
}

export async function completeObject(request: ObjectRequest): Promise<unknown> {
  await request.beforeModel?.();
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const result = await generateText({
      model: anthropic(),
      system: request.system,
      prompt: request.prompt,
      output: Output.object({ schema: request.schema, name: request.name }),
      maxOutputTokens: agentLimits.maxOutputTokens,
      timeout: agentLimits.timeoutMs,
      maxRetries: 2,
    });
    inputTokens = result.totalUsage.inputTokens ?? 0;
    outputTokens = result.totalUsage.outputTokens ?? 0;
    return result.output;
  } finally {
    await request.onUsage?.({ inputTokens, outputTokens });
  }
}

export async function streamChat(ctx: AgentContext, messages: UIMessage[], abortSignal: AbortSignal) {
  const defined = createChatTools(ctx);
  const tools = {
    query_transactions: tool(defined.query_transactions),
    get_budget_status: tool(defined.get_budget_status),
    forecast: tool(defined.forecast),
    suggest_reallocation: tool(defined.suggest_reallocation),
    categorize: tool(defined.categorize),
    propose_budget_change: tool(defined.propose_budget_change),
  };
  return streamText({
    model: anthropic(),
    system: chatSystemPrompt(),
    messages: await convertToModelMessages(messages),
    tools,
    stopWhen: stepCountIs(agentLimits.maxSteps),
    maxOutputTokens: agentLimits.maxOutputTokens,
    timeout: agentLimits.timeoutMs,
    abortSignal,
    maxRetries: 2,
    prepareStep: async () => {
      await ctx.beforeModel?.();
      return {};
    },
    onStepFinish: async (step) => {
      await recordUsage(ctx, {
        name: "chat",
        inputTokens: step.usage.inputTokens ?? 0,
        outputTokens: step.usage.outputTokens ?? 0,
      });
    },
    onError: async () => {
      await recordUsage(ctx, { name: "chat", inputTokens: 0, outputTokens: 0 });
    },
  });
}
