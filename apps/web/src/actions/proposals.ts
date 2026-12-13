"use server";

import { revalidatePath } from "next/cache";
import { actionFailure, canInvite, type ActionResult } from "@bo/shared";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

function messageFor(code: string): ActionResult<{ status: string }> {
  if (code.includes("not_found")) return actionFailure("That proposal was not found.", "NOT_FOUND");
  if (code.includes("not_allowed") || code.includes("not_authenticated")) {
    return actionFailure("Only owners and admins can decide a proposal.", "FORBIDDEN");
  }
  if (code.includes("stale")) return actionFailure("The budget changed since this proposal was written.", "VALIDATION");
  if (code.includes("not_pending")) return actionFailure("That proposal is no longer pending.", "VALIDATION");
  return actionFailure("The proposal could not be updated.", "INTERNAL");
}

export async function applyProposal(id: string): Promise<ActionResult<{ status: string }>> {
  return decideProposal(id, "approve");
}

export async function decideProposal(id: string, decision: "approve" | "reject"): Promise<ActionResult<{ status: string }>> {
  try {
    const context = await getTenantContext();
    if (!canInvite(context.role)) {
      return actionFailure("Only owners and admins can decide a proposal.", "FORBIDDEN");
    }
    const supabase = await createClient();
    const existing = await supabase
      .from("action_proposals")
      .select("id, status, kind")
      .eq("id", id)
      .eq("tenant_id", context.tenantId)
      .maybeSingle();
    if (!existing.data) return actionFailure("That proposal was not found.", "NOT_FOUND");
    if (decision === "approve" && existing.data.status === "applied") {
      return { ok: true, data: { status: "applied" } };
    }
    if (decision === "reject" && existing.data.status === "rejected") {
      return { ok: true, data: { status: "rejected" } };
    }
    const result = decision === "reject"
      ? await supabase.rpc("reject_proposal", { _id: id })
      : existing.data.kind === "create_budget"
        ? await supabase.rpc("apply_create_budget", { _proposal_id: id })
        : existing.data.kind === "update_budget_plan"
          ? { data: null, error: { message: "stale" } }
          : await supabase.rpc("apply_proposal", { _id: id });
    if (result.error || !result.data) return messageFor(result.error?.message ?? "not_found");
    revalidatePath("/app");
    revalidatePath("/app/proposals");
    revalidatePath("/app/budgets");
    revalidatePath("/app/chat");
    return { ok: true, data: { status: decision === "approve" ? "applied" : "rejected" } };
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return actionFailure(error.code === "UNAUTHENTICATED" ? "Sign in required." : "Choose a workspace first.", error.code === "UNAUTHENTICATED" ? "UNAUTHENTICATED" : "FORBIDDEN");
    }
    return actionFailure("The proposal could not be updated.", "INTERNAL");
  }
}
