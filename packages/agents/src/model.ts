import { createAnthropic } from "@ai-sdk/anthropic";
import { createXai } from "@ai-sdk/xai";
import { generateText, Output, streamText, stepCountIs, tool, convertToModelMessages, type UIMessage } from "ai";
import { askUserInputSchema, askUserResultSchema } from "@bo/shared";
import { agentLimits, anthropicModelId, chatModelId } from "./config";
import type { ObjectRequest } from "./context";
import { chatSystemPrompt } from "./prompts/chat";
import { createChatTools } from "./tools/finance-tools";
import { recordUsage } from "./usage";
import type { AgentContext } from "./context";

function anthropic(modelId = anthropicModelId()) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  return createAnthropic({ apiKey })(modelId);
}

function chatLanguageModel() {
  const apiKey = process.env.XAI_API_KEY?.trim();
  if (apiKey) {
    return createXai({ apiKey }).chat(chatModelId());
  }
  return anthropic();
}

export async function completeObject(request: ObjectRequest): Promise<unknown> {
  await request.beforeModel?.();
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const result = await generateText({
      model: anthropic(request.modelId),
      system: request.system,
      prompt: request.prompt,
      output: Output.object({ schema: request.schema, name: request.name }),
      maxOutputTokens: request.maxOutputTokens ?? agentLimits.maxOutputTokens,
      timeout: agentLimits.timeoutMs,
      maxRetries: 2,
      providerOptions: {
        anthropic: { cacheControl: { type: "ephemeral" } },
      },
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
    ask_user: tool({
      description: "Ask the person up to four structured questions. The chat form collects the answer. Do not guess.",
      inputSchema: askUserInputSchema,
      outputSchema: askUserResultSchema,
    }),
    query_transactions: tool(defined.query_transactions),
    get_budget_status: tool(defined.get_budget_status),
    forecast: tool(defined.forecast),
    suggest_reallocation: tool(defined.suggest_reallocation),
    categorize_transactions: tool(defined.categorize_transactions),
    propose_budget_change: tool(defined.propose_budget_change),
    get_intake_profile: tool(defined.get_intake_profile),
    save_intake_answers: tool(defined.save_intake_answers),
    run_intake_step: tool(defined.run_intake_step),
    draft_budget_plan: tool(defined.draft_budget_plan),
    review_budget_plan: tool(defined.review_budget_plan),
    propose_budget_plan: tool(defined.propose_budget_plan),
  };
  return streamText({
    model: chatLanguageModel(),
    system: chatSystemPrompt(),
    messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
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
