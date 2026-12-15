import type { BudgetPlan, IntakeProfile } from "@bo/shared";

export type StoredTransaction = {
  id: string;
  tenantId: string;
  occurredOn: string;
  description: string;
  amountCents: number;
  category: string | null;
  categorySource: string | null;
};

export type StoredBudget = {
  id: string;
  tenantId: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
};

export type StoredLine = {
  id: string;
  tenantId: string;
  budgetId: string;
  category: string;
  amountCents: number;
  locked: boolean;
};

export type StoredProposal = {
  id: string;
  tenantId: string;
  budgetId: string;
  fromCategory: string;
  toCategory: string;
  amountCents: number;
  fromBefore: number;
  fromAfter: number;
  toBefore: number;
  toAfter: number;
  reason: string;
  status: "pending";
};

export type TransactionQuery = {
  start?: string;
  end?: string;
  category?: string;
  text?: string;
  minAmountCents?: number;
  maxAmountCents?: number;
  limit: number;
};

export type MemoryMatch = {
  description: string;
  category: string;
};

export type AgentKind = "chat" | "analyst" | "categorizer" | "intake" | "planner" | "reviewer" | "supervisor";

export type StoredIntake = {
  id: string;
  data: IntakeProfile;
  status: "draft" | "complete";
};

export type StoredPlanProposal = {
  id: string;
  kind: "create_budget";
  status: "pending";
  reasoning: string;
};

export type AgentStore = {
  queryTransactions(query: TransactionQuery): Promise<StoredTransaction[]>;
  listBudgets(): Promise<StoredBudget[]>;
  listLines(budgetId: string): Promise<StoredLine[]>;
  transactionsBetween(start: string, end: string): Promise<StoredTransaction[]>;
  insertProposal(proposal: Omit<StoredProposal, "id" | "status" | "tenantId">): Promise<StoredProposal>;
  recordAgentAudit(entity: string, entityId: string, metadata: Record<string, string | number>, action?: string): Promise<void>;
  listUncategorized(limit: number): Promise<StoredTransaction[]>;
  listTransactionsByIds(ids: readonly string[]): Promise<StoredTransaction[]>;
  setAgentCategory(id: string, category: string): Promise<void>;
  knownCategories(): Promise<string[]>;
  matchMemory(embedding: readonly number[], limit: number): Promise<MemoryMatch[]>;
  saveEmbedding(description: string, embedding: readonly number[]): Promise<void>;
  listMissingEmbeddings(limit: number): Promise<{ description: string }[]>;
  getIntake(): Promise<StoredIntake | null>;
  saveIntake(data: IntakeProfile, status: "draft" | "complete"): Promise<StoredIntake>;
  insertPlanProposal(input: {
    after: BudgetPlan;
    reasoning: string;
    idempotencyKey?: string;
    threadId?: string;
    runId?: string;
    supersedesId?: string;
  }): Promise<StoredPlanProposal>;
  insertRun(input: {
    kind: AgentKind;
    summary: string;
    inputTokens: number;
    outputTokens: number;
    threadId?: string;
    status?: "running" | "completed" | "failed" | "aborted" | "awaiting_input" | "awaiting_approval";
  }): Promise<{ id: string }>;
  updateRun(id: string, patch: {
    inputTokens: number;
    outputTokens: number;
    status: "completed" | "failed" | "aborted" | "awaiting_input" | "awaiting_approval";
    error?: string | null;
  }): Promise<void>;
  insertMessage(runId: string, role: "user" | "assistant", content: string, extra?: { threadId?: string; parts?: unknown }): Promise<void>;
  listRuns(kind: "chat" | "analyst"): Promise<{ id: string; summary: string; createdAt: string }[]>;
  listMessages(runId: string): Promise<{ id: string; role: "user" | "assistant"; content: string }[]>;
};
