export const defaultAnthropicModel = "claude-sonnet-5-5";
export const defaultEmbeddingModel = "text-embedding-3-small";
export const embeddingDimensions = 1536;

export const agentLimits = {
  maxSteps: 10,
  maxOutputTokens: 1200,
  specialistOutputTokens: 800,
  specialistSteps: 1,
  maxRepairAttempts: 2,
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

export function embeddingModelId(): string {
  return process.env.EMBEDDING_MODEL?.trim() || defaultEmbeddingModel;
}

export function categorizerModelId(): string {
  return process.env.CATEGORIZER_MODEL?.trim() || anthropicModelId();
}
