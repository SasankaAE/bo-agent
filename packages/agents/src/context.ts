import type { MemberRole } from "@bo/shared";
import type { z } from "zod/v4";
import type { AgentStore } from "./store";

export type ObjectRequest = {
  name: string;
  system: string;
  prompt: string;
  schema: z.ZodType;
  modelId?: string;
  maxOutputTokens?: number;
  beforeModel?: () => Promise<void>;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => Promise<void> | void;
};

export type AgentContext = {
  tenantId: string;
  userId: string;
  role: MemberRole;
  today: string;
  threadId?: string;
  runId?: string;
  db: AgentStore;
  completeObject?: (request: ObjectRequest) => Promise<unknown>;
  persistUsage?: (usage: { name: string; inputTokens: number; outputTokens: number }) => Promise<void>;
  beforeModel?: () => Promise<void>;
  run?: { startedAt: number; calls: Record<string, number>; proposals: number };
};
