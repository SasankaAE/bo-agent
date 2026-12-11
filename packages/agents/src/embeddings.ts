import { createOpenAI } from "@ai-sdk/openai";
import { embed, embedMany } from "ai";
import { embeddingDimensions, embeddingModelId } from "./config";

function embeddingModel() {
  const apiKey = process.env.EMBEDDING_API_KEY;
  if (!apiKey) {
    throw new Error("EMBEDDING_API_KEY is not set");
  }
  return createOpenAI({ apiKey }).embedding(embeddingModelId());
}

function assertDimensions(vector: number[]): number[] {
  if (vector.length !== embeddingDimensions) {
    throw new Error("Embedding dimension mismatch");
  }
  return vector;
}

export async function embedText(text: string): Promise<number[]> {
  const result = await embed({ model: embeddingModel(), value: text.slice(0, 500) });
  return assertDimensions(result.embedding);
}

export async function embedTexts(texts: readonly string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const result = await embedMany({
    model: embeddingModel(),
    values: texts.map((text) => text.slice(0, 500)),
  });
  return result.embeddings.map(assertDimensions);
}
