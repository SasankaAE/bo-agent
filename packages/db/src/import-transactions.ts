import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportError, ImportResult, TransactionInput } from "@bo/shared";
import { dedupeHash, transactionInputSchema } from "@bo/shared";
import type { Database } from "./types";

type Client = SupabaseClient<Database>;

export type ImportCandidate = TransactionInput & { row: number; dedupeHash?: string };

const batchSize = 500;

export async function importTransactions(
  supabase: Client,
  tenantId: string,
  userId: string,
  candidates: readonly ImportCandidate[],
  currency: string,
): Promise<ImportResult> {
  const errors: ImportError[] = [];
  const ready: { row: number; hash: string; input: TransactionInput }[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    const parsed = transactionInputSchema.safeParse({ ...candidate, currency });
    if (!parsed.success) {
      errors.push({
        row: candidate.row,
        field: parsed.error.issues[0]?.path[0]?.toString() ?? "row",
        message: parsed.error.issues[0]?.message ?? "Invalid row",
      });
      continue;
    }
    const hash = dedupeHash({
      occurredOn: parsed.data.occurredOn,
      description: parsed.data.description,
      amountCents: parsed.data.amountCents,
      currency: parsed.data.currency,
    });
    if (seen.has(hash)) {
      errors.push({ row: candidate.row, field: "row", message: "Duplicate of an earlier row in this file" });
      continue;
    }
    seen.add(hash);
    ready.push({ row: candidate.row, hash, input: parsed.data });
  }

  let inserted = 0;
  let duplicates = 0;

  for (let offset = 0; offset < ready.length; offset += batchSize) {
    const batch = ready.slice(offset, offset + batchSize);
    const hashes = batch.map((row) => row.hash);
    const existing = await supabase
      .from("transactions")
      .select("dedupe_hash")
      .eq("tenant_id", tenantId)
      .in("dedupe_hash", hashes);
    if (existing.error) {
      throw new Error(existing.error.message);
    }
    const existingHashes = new Set((existing.data ?? []).map((row) => row.dedupe_hash));
    const fresh = batch.filter((row) => !existingHashes.has(row.hash));
    duplicates += batch.length - fresh.length;
    if (fresh.length === 0) continue;

    const written = await supabase.from("transactions").insert(
      fresh.map((row) => ({
        tenant_id: tenantId,
        occurred_on: row.input.occurredOn,
        description: row.input.description,
        amount_cents: row.input.amountCents,
        currency: row.input.currency,
        category: row.input.category,
        category_source: row.input.categorySource,
        dedupe_hash: row.hash,
        created_by: userId,
      })),
    );
    if (written.error) {
      if (written.error.code === "23505") {
        duplicates += fresh.length;
        continue;
      }
      throw new Error(written.error.message);
    }
    inserted += fresh.length;
  }

  return { inserted, duplicates, errors };
}
