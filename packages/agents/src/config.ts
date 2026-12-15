export const defaultAnthropicModel = "claude-sonnet-5-5";
/** xAI model for `/api/chat` streaming (see https://docs.x.ai/docs/models). */
export const defaultXaiChatModel = "grok-4.7";
export const defaultEmbeddingModel = "text-embedding-3-small";
export const embeddingDimensions = 1536;

export const agentLimits = {
  maxSteps: 10,
  maxOutputTokens: 1200,
  specialistOutputTokens: 800,
  specialistSteps: 1,
  maxRepairAttempts: 2,
  maxPlanRevisions: 3,
  graphRecursionLimit: 40,
  timeoutMs: 30_000,
  maxRows: 200,
  maxDescriptionLength: 80,
  maxMessages: 40,
  maxMessageChars: 4_000,
  maxBodyChars: 80_000,
  categorizeBatchSize: 25,
  maxCategorizePerRun: 100,
  memoryMatches: 5,
  minConfidence: 0.8,
  maxProposalsPerRun: 5,
  maxCallsPerTool: 4,
  maxChangePercent: 50,
  promptTextLimit: 200,
  embeddingBackfillBatch: 50,
} as const;

export function anthropicModelId(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || defaultAnthropicModel;
}

export function chatModelId(): string {
  const raw = process.env.XAI_CHAT_MODEL?.trim() || defaultXaiChatModel;
  if (raw === "grok-4-7") return defaultXaiChatModel;
  return raw;
}

/** Model id recorded in usage events for the interactive chat stream. */
export function activeChatModelId(): string {
  return process.env.XAI_API_KEY?.trim() ? chatModelId() : anthropicModelId();
}

export function embeddingModelId(): string {
  return process.env.EMBEDDING_MODEL?.trim() || defaultEmbeddingModel;
}

export function categorizerModelId(): string {
  return process.env.CATEGORIZER_MODEL?.trim() || anthropicModelId();
}

/** Fast model id for graph routing, review copy, and titles. The planner keeps `ANTHROPIC_MODEL`. */
export function graphRouteModelId(): string {
  return process.env.GRAPH_ROUTE_MODEL?.trim() || categorizerModelId();
}

export function agentEngine(): "legacy" | "langgraph" {
  return process.env.AGENT_ENGINE === "langgraph" ? "langgraph" : "legacy";
}
