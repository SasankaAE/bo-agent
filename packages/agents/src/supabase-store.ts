import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@bo/db/types";
import { intakeProfileSchema, type BudgetPlan, type IntakeProfile } from "@bo/shared";
import type { AgentStore, MemoryMatch, StoredProposal, StoredTransaction, TransactionQuery } from "./store";

type Client = SupabaseClient<Database>;

function vectorLiteral(embedding: readonly number[]): string {
  return `[${embedding.join(",")}]`;
}

export function supabaseAgentStore(client: Client, tenantId: string, userId: string): AgentStore {
  return {
    async queryTransactions(query: TransactionQuery) {
      let request = client
        .from("transactions")
        .select("id, tenant_id, occurred_on, description, amount_cents, category, category_source")
        .eq("tenant_id", tenantId)
        .order("occurred_on", { ascending: false })
        .limit(query.limit);
      if (query.start) request = request.gte("occurred_on", query.start);
      if (query.end) request = request.lte("occurred_on", query.end);
      if (query.category) request = request.eq("category", query.category);
      if (query.text) request = request.ilike("description", `%${query.text.replace(/[%_]/g, "")}%`);
      if (query.minAmountCents !== undefined) request = request.gte("amount_cents", query.minAmountCents);
      if (query.maxAmountCents !== undefined) request = request.lte("amount_cents", query.maxAmountCents);
      const result = await request;
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map(toTransaction);
    },
    async listBudgets() {
      const result = await client
        .from("budgets")
        .select("id, tenant_id, name, period_start, period_end, currency")
        .eq("tenant_id", tenantId)
        .order("period_start", { ascending: false });
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map((row) => ({
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        periodStart: row.period_start,
        periodEnd: row.period_end,
        currency: row.currency,
      }));
    },
    async listLines(budgetId) {
      const result = await client
        .from("budget_lines")
        .select("id, tenant_id, budget_id, category, amount_cents, locked")
        .eq("tenant_id", tenantId)
        .eq("budget_id", budgetId);
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map((row) => ({
        id: row.id,
        tenantId: row.tenant_id,
        budgetId: row.budget_id,
        category: row.category,
        amountCents: row.amount_cents,
        locked: row.locked,
      }));
    },
    async transactionsBetween(start, end) {
      return this.queryTransactions({ start, end, limit: 2000 });
    },
    async insertProposal(proposal): Promise<StoredProposal> {
      const result = await client
        .from("action_proposals")
        .insert({ ...proposalToRow(tenantId, proposal), status: "pending" })
        .select("id, tenant_id, budget_id, from_category, to_category, amount_cents, from_before, from_after, to_before, to_after, reason, status")
        .single();
      const row = result.data;
      if (
        result.error ||
        !row?.budget_id ||
        !row.from_category ||
        !row.to_category ||
        row.amount_cents === null ||
        row.from_before === null ||
        row.from_after === null ||
        row.to_before === null ||
        row.to_after === null
      ) {
        throw new Error(result.error?.message ?? "proposal failed");
      }
      return {
        id: row.id,
        tenantId: row.tenant_id,
        budgetId: row.budget_id,
        fromCategory: row.from_category,
        toCategory: row.to_category,
        amountCents: row.amount_cents,
        fromBefore: row.from_before,
        fromAfter: row.from_after,
        toBefore: row.to_before,
        toAfter: row.to_after,
        reason: row.reason,
        status: "pending",
      };
    },
    async recordAgentAudit(entity, entityId, metadata, action = "propose") {
      const result = await client.rpc("record_agent_audit", {
        p_tenant: tenantId,
        p_action: action,
        p_entity: entity,
        p_entity_id: entityId,
        p_metadata: metadata,
      });
      if (result.error) throw new Error(result.error.message);
    },
    async listUncategorized(limit) {
      const result = await client
        .from("transactions")
        .select("id, tenant_id, occurred_on, description, amount_cents, category, category_source")
        .eq("tenant_id", tenantId)
        .is("category", null)
        .limit(limit);
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map(toTransaction);
    },
    async listTransactionsByIds(ids) {
      if (ids.length === 0) return [];
      const result = await client
        .from("transactions")
        .select("id, tenant_id, occurred_on, description, amount_cents, category, category_source")
        .eq("tenant_id", tenantId)
        .in("id", [...ids]);
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map(toTransaction);
    },
    async setAgentCategory(id, category) {
      const result = await client
        .from("transactions")
        .update({ category, category_source: "agent" })
        .eq("tenant_id", tenantId)
        .eq("id", id);
      if (result.error) throw new Error(result.error.message);
    },
    async knownCategories() {
      const result = await client.from("budget_lines").select("category").eq("tenant_id", tenantId);
      if (result.error) throw new Error(result.error.message);
      return [...new Set((result.data ?? []).map((row) => row.category))];
    },
    async matchMemory(embedding, limit): Promise<MemoryMatch[]> {
      const result = await client.rpc("match_category_memory", {
        _tenant: tenantId,
        _embedding: vectorLiteral(embedding),
        _limit: limit,
      });
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map((row) => ({ description: row.description, category: row.category }));
    },
    async saveEmbedding(description, embedding) {
      const result = await client
        .from("category_memory")
        .update({ embedding: vectorLiteral(embedding) })
        .eq("tenant_id", tenantId)
        .eq("description", description);
      if (result.error) throw new Error(result.error.message);
    },
    async listMissingEmbeddings(limit) {
      const result = await client
        .from("category_memory")
        .select("description")
        .eq("tenant_id", tenantId)
        .is("embedding", null)
        .limit(limit);
      if (result.error) throw new Error(result.error.message);
      return result.data ?? [];
    },
    async getIntake() {
      const result = await client
        .from("intake_profiles")
        .select("id, data, status")
        .eq("tenant_id", tenantId)
        .eq("user_id", userId)
        .maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) return null;
      const parsed = intakeProfileSchema.safeParse(result.data.data);
      return {
        id: result.data.id,
        data: parsed.success ? parsed.data : {},
        status: result.data.status === "complete" ? "complete" : "draft",
      };
    },
    async saveIntake(data: IntakeProfile, status: "draft" | "complete") {
      const result = await client
        .from("intake_profiles")
        .upsert(
          { tenant_id: tenantId, user_id: userId, data: data as Json, status },
          { onConflict: "tenant_id,user_id" },
        )
        .select("id, data, status")
        .single();
      if (result.error || !result.data) throw new Error(result.error?.message ?? "intake failed");
      return { id: result.data.id, data, status };
    },
    async insertPlanProposal(input: {
      after: BudgetPlan;
      reasoning: string;
      idempotencyKey?: string;
      threadId?: string;
      runId?: string;
      supersedesId?: string;
    }) {
      const reasoning = input.reasoning.trim().slice(0, 2000);
      if (input.idempotencyKey) {
        const existing = await client
          .from("action_proposals")
          .select("id, reasoning")
          .eq("tenant_id", tenantId)
          .eq("idempotency_key", input.idempotencyKey)
          .maybeSingle();
        if (existing.data) {
          return {
            id: existing.data.id,
            kind: "create_budget" as const,
            status: "pending" as const,
            reasoning: existing.data.reasoning ?? reasoning,
          };
        }
      }
      const result = await client
        .from("action_proposals")
        .insert({
          tenant_id: tenantId,
          kind: "create_budget",
          status: "pending",
          reason: reasoning.slice(0, 200) || "Create budget",
          reasoning,
          before: null,
          after: input.after as Json,
          budget_id: null,
          amount_cents: null,
          from_category: null,
          to_category: null,
          from_before: null,
          from_after: null,
          to_before: null,
          to_after: null,
          ...(input.idempotencyKey ? { idempotency_key: input.idempotencyKey } : {}),
          ...(input.threadId ? { thread_id: input.threadId } : {}),
          ...(input.runId ? { run_id: input.runId } : {}),
          ...(input.supersedesId ? { supersedes_id: input.supersedesId } : {}),
        })
        .select("id")
        .single();
      if (result.error || !result.data) throw new Error(result.error?.message ?? "proposal failed");
      return { id: result.data.id, kind: "create_budget" as const, status: "pending" as const, reasoning };
    },
    async insertRun(input) {
      const result = await client
        .from("agent_runs")
        .insert({
          tenant_id: tenantId,
          user_id: userId || null,
          kind: input.kind,
          summary: input.summary.slice(0, 4000),
          input_tokens: input.inputTokens,
          output_tokens: input.outputTokens,
          thread_id: input.threadId ?? null,
          status: input.status ?? "completed",
        })
        .select("id")
        .single();
      if (result.error || !result.data) throw new Error(result.error?.message ?? "run failed");
      return { id: result.data.id };
    },
    async updateRun(id, patch) {
      const result = await client
        .from("agent_runs")
        .update({
          input_tokens: patch.inputTokens,
          output_tokens: patch.outputTokens,
          status: patch.status,
          error: patch.error ?? null,
        })
        .eq("id", id)
        .eq("tenant_id", tenantId);
      if (result.error) throw new Error(result.error.message);
    },
    async insertMessage(runId, role, content, extra) {
      const trimmed = content.trim().slice(0, 8000);
      if (!trimmed) return;
      const result = await client.from("agent_messages").insert({
        tenant_id: tenantId,
        run_id: runId,
        role,
        content: trimmed,
        thread_id: extra?.threadId ?? null,
        parts: (extra?.parts as Json | undefined) ?? null,
      });
      if (result.error) throw new Error(result.error.message);
    },
    async listRuns(kind) {
      const result = await client
        .from("agent_runs")
        .select("id, summary, created_at")
        .eq("tenant_id", tenantId)
        .eq("kind", kind)
        .order("created_at", { ascending: false })
        .limit(20);
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).map((row) => ({ id: row.id, summary: row.summary, createdAt: row.created_at }));
    },
    async listMessages(runId) {
      const result = await client
        .from("agent_messages")
        .select("id, role, content")
        .eq("tenant_id", tenantId)
        .eq("run_id", runId)
        .order("created_at", { ascending: true });
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? []).flatMap((row) =>
        row.role === "user" || row.role === "assistant" ? [{ id: row.id, role: row.role, content: row.content }] : [],
      );
    },
  };
}

function toTransaction(row: {
  id: string;
  tenant_id: string;
  occurred_on: string;
  description: string;
  amount_cents: number;
  category: string | null;
  category_source: string | null;
}): StoredTransaction {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    occurredOn: row.occurred_on,
    description: row.description,
    amountCents: row.amount_cents,
    category: row.category,
    categorySource: row.category_source,
  };
}

function proposalToRow(tenantId: string, proposal: Omit<StoredProposal, "id" | "status" | "tenantId">) {
  return {
    tenant_id: tenantId,
    budget_id: proposal.budgetId,
    from_category: proposal.fromCategory,
    to_category: proposal.toCategory,
    amount_cents: proposal.amountCents,
    from_before: proposal.fromBefore,
    from_after: proposal.fromAfter,
    to_before: proposal.toBefore,
    to_after: proposal.toAfter,
    reason: proposal.reason,
  };
}
