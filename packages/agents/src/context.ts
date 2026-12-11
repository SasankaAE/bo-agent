import type { MemberRole } from "@bo/shared";
import type { z } from "zod/v4";
import type { AgentStore } from "./store";

export type ObjectRequest = {
  name: string;
  system: string;
  prompt: string;
  schema: z.ZodType;
};

export type AgentContext = {
  tenantId: string;
  userId: string;
  role: MemberRole;
  today: string;
  db: AgentStore;
  completeObject?: (request: ObjectRequest) => Promise<unknown>;
};
