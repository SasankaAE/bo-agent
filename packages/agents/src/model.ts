import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, Output, streamText, stepCountIs, tool, convertToModelMessages, type UIMessage } from "ai";
import { agentLimits, anthropicModelId } from "./config";
import type { ObjectRequest } from "./context";
import { chatSystemPrompt } from "./prompts/chat";
import { createChatTools } from "./tools/finance-tools";
import type { AgentContext } from "./context";

function anthropic() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  return createAnthropic({ apiKey })(anthropicModelId());
}

export async function completeObject(request: ObjectRequest): Promise<unknown> {
  const result = await generateText({
    model: anthropic(),
    system: request.system,
    prompt: request.prompt,
    output: Output.object({ schema: request.schema, name: request.name }),
    maxOutputTokens: agentLimits.maxOutputTokens,
    timeout: agentLimits.timeoutMs,
    maxRetries: 2,
  });
  return result.output;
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
    maxRetries: 1,
  });
}
