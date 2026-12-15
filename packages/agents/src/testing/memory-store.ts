import type { BudgetPlan, IntakeProfile } from "@bo/shared";
import type { AgentKind, AgentStore, StoredBudget, StoredIntake, StoredLine, StoredPlanProposal, StoredProposal, StoredTransaction, TransactionQuery } from "../store";

export class MemoryStore implements AgentStore {
  proposals: StoredProposal[] = [];
  planProposals: StoredPlanProposal[] = [];
  private proposalKeys = new Map<string, StoredPlanProposal>();
  intake: StoredIntake | null = null;
  audits: { entityId: string }[] = [];
  runs: { id: string; kind: string; summary: string; createdAt: string }[] = [];
  messages: { id: string; runId: string; role: "user" | "assistant"; content: string }[] = [];
  embeddings = new Map<string, number[]>();

  constructor(
    private readonly tenantId: string,
    private readonly transactions: StoredTransaction[],
    private readonly budgets: StoredBudget[],
    private readonly lines: StoredLine[],
  ) {}

  async queryTransactions(query: TransactionQuery) {
    return this.transactions
      .filter((row) => row.tenantId === this.tenantId)
      .filter((row) => (query.start ? row.occurredOn >= query.start : true))
      .filter((row) => (query.end ? row.occurredOn <= query.end : true))
      .filter((row) => (query.category ? row.category === query.category : true))
      .filter((row) => (query.text ? row.description.toLowerCase().includes(query.text.toLowerCase()) : true))
      .filter((row) => (query.minAmountCents !== undefined ? row.amountCents >= query.minAmountCents : true))
      .filter((row) => (query.maxAmountCents !== undefined ? row.amountCents <= query.maxAmountCents : true))
      .slice(0, query.limit);
  }

  async listBudgets() {
    return this.budgets.filter((row) => row.tenantId === this.tenantId);
  }

  async listLines(budgetId: string) {
    return this.lines.filter((row) => row.tenantId === this.tenantId && row.budgetId === budgetId);
  }

  async transactionsBetween(start: string, end: string) {
    return this.queryTransactions({ start, end, limit: 2000 });
  }

  async insertProposal(proposal: Omit<StoredProposal, "id" | "status" | "tenantId">) {
    const stored: StoredProposal = { ...proposal, id: `proposal-${this.proposals.length + 1}`, tenantId: this.tenantId, status: "pending" };
    this.proposals.push(stored);
    return stored;
  }

  async recordAgentAudit(_entity: string, entityId: string) {
    this.audits.push({ entityId });
  }

  async listUncategorized(limit: number) {
    return this.transactions.filter((row) => row.tenantId === this.tenantId && row.category === null).slice(0, limit);
  }

  async listTransactionsByIds(ids: readonly string[]) {
    const wanted = new Set(ids);
    return this.transactions.filter((row) => row.tenantId === this.tenantId && wanted.has(row.id));
  }

  async setAgentCategory(id: string, category: string) {
    const row = this.transactions.find((item) => item.tenantId === this.tenantId && item.id === id);
    if (!row) return;
    row.category = category;
    row.categorySource = "agent";
  }

  async knownCategories() {
    return [...new Set(this.lines.filter((row) => row.tenantId === this.tenantId).map((row) => row.category))];
  }

  async matchMemory() {
    return [];
  }

  async saveEmbedding(description: string, embedding: readonly number[]) {
    this.embeddings.set(description, [...embedding]);
  }

  async listMissingEmbeddings() {
    return [];
  }

  async getIntake() {
    return this.intake;
  }

  async saveIntake(data: IntakeProfile, status: "draft" | "complete") {
    this.intake = { id: this.intake?.id ?? "intake-1", data, status };
    return this.intake;
  }

  async insertPlanProposal(input: {
    after: BudgetPlan;
    reasoning: string;
    idempotencyKey?: string;
    threadId?: string;
    runId?: string;
    supersedesId?: string;
  }) {
    if (input.idempotencyKey) {
      const existing = this.proposalKeys.get(input.idempotencyKey);
      if (existing) return existing;
    }
    const stored: StoredPlanProposal = {
      id: `plan-${this.planProposals.length + 1}`,
      kind: "create_budget",
      status: "pending",
      reasoning: input.reasoning,
    };
    this.planProposals.push(stored);
    if (input.idempotencyKey) this.proposalKeys.set(input.idempotencyKey, stored);
    return stored;
  }

  async insertRun(input: { kind: AgentKind; summary: string }) {
    const id = `run-${this.runs.length + 1}`;
    this.runs.push({ id, kind: input.kind, summary: input.summary, createdAt: "2026-12-11T00:00:00Z" });
    return { id };
  }

  async updateRun() {}

  async insertMessage(runId: string, role: "user" | "assistant", content: string) {
    this.messages.push({ id: `message-${this.messages.length + 1}`, runId, role, content });
  }

  async listRuns(kind: "chat" | "analyst") {
    return this.runs.filter((run) => run.kind === kind);
  }

  async listMessages(runId: string) {
    return this.messages.filter((message) => message.runId === runId);
  }
}
