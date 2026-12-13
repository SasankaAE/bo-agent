import { z } from "zod/v4";
import { agentLimits, categorizerModelId } from "../config";
import type { AgentContext } from "../context";
import { embedTexts } from "../embeddings";
import { asData, sanitizeUntrusted } from "../guard";
import { categorizerSystemPrompt } from "../prompts/categorizer";

const resultSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      category: z.string(),
      confidence: z.number().min(0).max(1),
    }),
  ).max(agentLimits.categorizeBatchSize),
});

export async function categorizeTransactions(ctx: AgentContext, ids?: readonly string[]) {
  if (!ctx.completeObject) {
    return { ok: false as const, error: "Categorization is not configured." };
  }
  try {
    const source = ids
      ? await ctx.db.listTransactionsByIds(ids)
      : await ctx.db.listUncategorized(agentLimits.maxCategorizePerRun);
    const rows = source.slice(0, agentLimits.maxCategorizePerRun);
    const allowed = [...new Set([...(await ctx.db.knownCategories()), "Other"])];
    const suggestions: { id: string; category: string; confidence: number; applied: boolean }[] = [];
    let applied = 0;

    for (let offset = 0; offset < rows.length; offset += agentLimits.categorizeBatchSize) {
      const batch = rows.slice(offset, offset + agentLimits.categorizeBatchSize);
      let vectors: number[][] = [];
      try {
        vectors = await embedTexts(batch.map((row) => row.description));
      } catch {
        vectors = [];
      }
      const packed = [];
      for (let index = 0; index < batch.length; index += 1) {
        const row = batch[index];
        if (!row) continue;
        const embedding = vectors[index] ?? [];
        const matches = embedding.length > 0 ? await ctx.db.matchMemory(embedding, agentLimits.memoryMatches) : [];
        packed.push({
          id: row.id,
          description: asData(sanitizeUntrusted(row.description).text),
          similar: matches.slice(0, agentLimits.memoryMatches),
        });
      }
      const raw = await ctx.completeObject({
        name: "category_assignments",
        system: categorizerSystemPrompt(allowed),
        prompt: JSON.stringify(packed),
        schema: resultSchema,
        modelId: categorizerModelId(),
        maxOutputTokens: agentLimits.specialistOutputTokens,
      });
      const parsed = resultSchema.safeParse(raw);
      if (!parsed.success) continue;
      for (const item of parsed.data.items) {
        const categoryAllowed = allowed.includes(item.category);
        const apply = categoryAllowed && item.confidence >= agentLimits.minConfidence && batch.some((row) => row.id === item.id);
        if (apply) {
          await ctx.db.setAgentCategory(item.id, item.category);
          applied += 1;
        }
        suggestions.push({ id: item.id, category: item.category, confidence: item.confidence, applied: apply });
      }
    }
    return { ok: true as const, data: { suggestions: suggestions.slice(0, agentLimits.maxCategorizePerRun), applied } };
  } catch {
    return { ok: false as const, error: "Categorization failed." };
  }
}
