"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { actionFailure, type ActionResult } from "@bo/shared";
import { BUDGET_COOKIE } from "@/lib/panel/constants";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export async function setActiveBudget(budgetId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const context = await getTenantContext();
    if (!z.string().uuid().safeParse(budgetId).success) return actionFailure("That budget is not valid.", "VALIDATION");
    const supabase = await createClient();
    const budget = await supabase.from("budgets").select("id").eq("id", budgetId).eq("tenant_id", context.tenantId).maybeSingle();
    if (!budget.data) return actionFailure("That budget was not found.", "NOT_FOUND");
    const jar = await cookies();
    jar.set(BUDGET_COOKIE, budgetId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/app");
    revalidatePath("/app", "layout");
    return { ok: true, data: { id: budgetId } };
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return actionFailure("Choose a workspace first.", "FORBIDDEN");
    }
    return actionFailure("The budget could not be selected.", "INTERNAL");
  }
}