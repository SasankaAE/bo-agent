import { supabaseAgentStore } from "@bo/agents";
import { assertThreadAccess, pendingGraphInterrupt, resumeAllowed, resumeFromAskUser, runBudgetGraph } from "@bo/agents/graph";
import { LimitError } from "@bo/shared";
import { z } from "zod";
import { AppError, errorResponse } from "@/lib/errors";
import { langGraphEnabled, partsForTurn } from "@/lib/chat/graph-stream";
import { enforceModelLimit } from "@/lib/quota";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;
export const preferredRegion = "bom1";

const bodySchema = z.object({
  threadId: z.string().uuid(),
  resumeValue: z.unknown(),
});

export async function POST(request: Request) {
  try {
    if (!langGraphEnabled()) return errorResponse(new AppError("VALIDATION", "The legacy chat engine does not resume a graph."));
    const context = await getTenantContext();
    const json: unknown = await request.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return errorResponse(new AppError("VALIDATION", "That resume payload is not valid."));
    await enforceModelLimit(context.tenantId, context.user.id, "request");
    const supabase = await createClient();
    const thread = await supabase
      .from("chat_threads")
      .select("tenant_id, user_id")
      .eq("id", parsed.data.threadId)
      .maybeSingle();
    const access = assertThreadAccess({
      row: thread.data,
      tenantId: context.tenantId,
      userId: context.user.id,
      role: context.role,
    });
    if (!access.ok) return errorResponse(new AppError("NOT_FOUND", "That conversation was not found."));
    const pending = await pendingGraphInterrupt({ tenantId: context.tenantId, chatThreadId: parsed.data.threadId });
    if (!pending) {
      return Response.json({ reply: "That step was already answered.", parts: [] });
    }
    const resume = resumeFromAskUser(pending.type, parsed.data.resumeValue);
    const allowed = resumeAllowed(pending.type, context.role, resume);
    if (!allowed.ok) return errorResponse(new AppError("FORBIDDEN", allowed.error));
    const store = supabaseAgentStore(supabase, context.tenantId, context.user.id);
    const run = await store.insertRun({
      kind: "chat",
      summary: "Resume",
      inputTokens: 0,
      outputTokens: 0,
      threadId: parsed.data.threadId,
      status: "running",
    });
    const turn = await runBudgetGraph({
      tenantId: context.tenantId,
      userId: context.user.id,
      role: context.role,
      today: new Date().toISOString().slice(0, 10),
      chatThreadId: parsed.data.threadId,
      runId: run.id,
      store,
      resume,
      applyProposal: async (proposalId) => {
        const result = await supabase.rpc("apply_create_budget", { _proposal_id: proposalId });
        return result.error ? { ok: false } : { ok: true };
      },
    });
    await store.updateRun(run.id, {
      inputTokens: 0,
      outputTokens: 0,
      status: turn.status === "failed" ? "failed" : turn.status === "completed" ? "completed" : turn.status,
    });
    const parts = partsForTurn(turn, run.id);
    if (turn.reply) {
      await store.insertMessage(run.id, "assistant", turn.reply, { threadId: parsed.data.threadId, parts });
    }
    return Response.json({ reply: turn.reply, status: turn.status, parts });
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return errorResponse(new AppError(error.code === "UNAUTHENTICATED" ? "UNAUTHENTICATED" : "FORBIDDEN"));
    }
    if (error instanceof LimitError) return errorResponse(new AppError(error.code, error.message, error.resetAt));
    return errorResponse(new AppError("PROVIDER_ERROR"));
  }
}
