"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { agentEngine, supabaseAgentStore } from "@bo/agents";
import { actionFailure, canInvite, LimitError, type ActionResult } from "@bo/shared";
import type { UIMessage } from "ai";
import { enforceModelLimit } from "@/lib/quota";
import { reportError } from "@/lib/errors";
import { BUDGET_COOKIE } from "@/lib/panel/constants";
import { createClient } from "@/lib/supabase/server";
import { supabaseRpcMessage } from "@/lib/supabase/rpc";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

function messageFor(detail: string): ActionResult<{ status: string }> {
  const code = detail.toLowerCase();
  if (code.includes("not_found") || code.includes("pgrst202")) {
    return actionFailure("That proposal was not found.", "NOT_FOUND");
  }
  if (code.includes("not_allowed") || code.includes("not_authenticated")) {
    return actionFailure("Only owners and admins can decide a proposal.", "FORBIDDEN");
  }
  if (code.includes("stale") || code.includes("immutable")) {
    return actionFailure("The budget changed since this proposal was written.", "VALIDATION");
  }
  if (code.includes("not_pending")) return actionFailure("That proposal is no longer pending.", "VALIDATION");
  if (code.includes("permission denied")) {
    return actionFailure("This workspace cannot update proposals yet. Database migrations may be incomplete.", "INTERNAL");
  }
  if (code.includes("action_proposals_status") || code.includes("23514")) {
    return actionFailure("This proposal cannot be marked applied until the database allows that status.", "VALIDATION");
  }
  return actionFailure("The proposal could not be updated.", "INTERNAL");
}

type DecisionData = { status: string; message?: string; parts?: UIMessage["parts"] };

export async function applyProposal(id: string): Promise<ActionResult<DecisionData>> {
  return decideProposal(id, "approve");
}

export async function decideProposal(id: string, decision: "approve" | "reject"): Promise<ActionResult<DecisionData>> {
  try {
    const context = await getTenantContext();
    if (!canInvite(context.role)) {
      return actionFailure("Only owners and admins can decide a proposal.", "FORBIDDEN");
    }
    const supabase = await createClient();
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : "";
    if (!uuid) return actionFailure("That proposal was not found.", "NOT_FOUND");

    const byId =
      agentEngine() === "langgraph"
        ? await supabase
            .from("action_proposals")
            .select("id, status, kind, thread_id")
            .eq("id", uuid)
            .eq("tenant_id", context.tenantId)
            .maybeSingle()
        : await supabase.from("action_proposals").select("id, status, kind").eq("id", uuid).eq("tenant_id", context.tenantId).maybeSingle();
    let proposal = byId.data;
    if (!proposal) {
      const fallback = await supabase
        .from("action_proposals")
        .select("id, status, kind")
        .eq("tenant_id", context.tenantId)
        .eq("kind", "create_budget")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      proposal = fallback.data ?? null;
    }
    if (!proposal) return actionFailure("That proposal was not found.", "NOT_FOUND");
    const proposalId = proposal.id;
    if (decision === "approve" && proposal.status === "applied") {
      return { ok: true, data: { status: "applied" } };
    }
    if (decision === "reject" && proposal.status === "rejected") {
      return { ok: true, data: { status: "rejected" } };
    }
    const result =
      decision === "reject"
        ? await supabase.rpc("reject_proposal", { _id: proposalId })
        : proposal.kind === "create_budget"
          ? await supabase.rpc("apply_create_budget", { _proposal_id: proposalId })
          : proposal.kind === "update_budget_plan"
            ? { data: null, error: { message: "stale" } }
            : await supabase.rpc("apply_proposal", { _id: proposalId });
    if (result.error) {
      const detail = supabaseRpcMessage(result.error);
      reportError(new Error(detail), { route: "proposal", proposalId, tenantId: context.tenantId });
      return messageFor(detail);
    }
    if (decision === "reject" && !result.data) return messageFor("not_found");
    if (decision === "approve" && proposal.kind !== "create_budget" && !result.data) {
      return messageFor("not_found");
    }
    if (decision === "approve" && proposal.kind === "create_budget") {
      const applied = await supabase
        .from("action_proposals")
        .select("budget_id")
        .eq("id", proposalId)
        .eq("tenant_id", context.tenantId)
        .maybeSingle();
      if (applied.data?.budget_id) {
        const jar = await cookies();
        jar.set(BUDGET_COOKIE, applied.data.budget_id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
      }
    }
    revalidatePath("/app", "layout");
    revalidatePath("/app/proposals");
    revalidatePath("/app/budgets");
    revalidatePath("/app/chat");
    const status = decision === "approve" ? "applied" : "rejected";
    const threadId = "thread_id" in proposal && typeof proposal.thread_id === "string" ? proposal.thread_id : null;
    if (agentEngine() === "langgraph" && threadId) {
      try {
        await enforceModelLimit(context.tenantId, context.user.id, "request");
        const { runBudgetGraph } = await import("@bo/agents/graph");
        const { partsForTurn } = await import("@/lib/chat/graph-stream");
        const store = supabaseAgentStore(supabase, context.tenantId, context.user.id);
        const run = await store.insertRun({
          kind: "chat",
          summary: "Proposal decision",
          inputTokens: 0,
          outputTokens: 0,
          threadId,
          status: "running",
        });
        const turn = await runBudgetGraph({
          tenantId: context.tenantId,
          userId: context.user.id,
          role: context.role,
          today: new Date().toISOString().slice(0, 10),
          chatThreadId: threadId,
          runId: run.id,
          store,
          resume: { decision: decision === "approve" ? "approve" : "reject", reason: decision === "reject" ? "Rejected from the plan card." : undefined },
          applyProposal: async (proposalId) => {
            const applied = await supabase.rpc("apply_create_budget", { _proposal_id: proposalId });
            return applied.error ? { ok: false } : { ok: true };
          },
        });
        await store.updateRun(run.id, {
          inputTokens: 0,
          outputTokens: 0,
          status: turn.status === "failed" ? "failed" : turn.status === "completed" ? "completed" : turn.status,
        });
        const parts = partsForTurn(turn, run.id);
        if (turn.reply) await store.insertMessage(run.id, "assistant", turn.reply, { threadId, parts });
        return { ok: true, data: { status, message: turn.reply, parts } };
      } catch (error) {
        if (!(error instanceof LimitError)) return { ok: true, data: { status } };
        return actionFailure(error.message, error.code);
      }
    }
    return { ok: true, data: { status } };
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return actionFailure(error.code === "UNAUTHENTICATED" ? "Sign in required." : "Choose a workspace first.", error.code === "UNAUTHENTICATED" ? "UNAUTHENTICATED" : "FORBIDDEN");
    }
    return actionFailure("The proposal could not be updated.", "INTERNAL");
  }
}
