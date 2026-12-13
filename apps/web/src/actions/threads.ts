"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionFailure, sanitizeText, type ActionResult } from "@bo/shared";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export async function renameChatThread(id: string, title: string): Promise<ActionResult<{ title: string }>> {
  try {
    if (!z.string().uuid().safeParse(id).success) return actionFailure("That thread is not valid.", "VALIDATION");
    const clean = sanitizeText(title, 80);
    if (clean.length < 1) return actionFailure("Title is required.", "VALIDATION");
    const context = await getTenantContext();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("chat_threads")
      .update({ title: clean })
      .eq("id", id)
      .eq("tenant_id", context.tenantId)
      .eq("user_id", context.user.id)
      .select("title")
      .maybeSingle();
    if (error || !data) return actionFailure("That thread was not found.", "NOT_FOUND");
    revalidatePath("/app", "layout");
    return { ok: true, data: { title: data.title } };
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return actionFailure("Choose a workspace first.", "FORBIDDEN");
    }
    return actionFailure("The thread could not be renamed.", "INTERNAL");
  }
}

export async function deleteChatThread(id: string): Promise<ActionResult<{ id: string }>> {
  try {
    if (!z.string().uuid().safeParse(id).success) return actionFailure("That thread is not valid.", "VALIDATION");
    const context = await getTenantContext();
    const supabase = await createClient();
    const { error } = await supabase
      .from("chat_threads")
      .delete()
      .eq("id", id)
      .eq("tenant_id", context.tenantId)
      .eq("user_id", context.user.id);
    if (error) return actionFailure("That thread could not be deleted.", "INTERNAL");
    revalidatePath("/app", "layout");
    return { ok: true, data: { id } };
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return actionFailure("Choose a workspace first.", "FORBIDDEN");
    }
    return actionFailure("The thread could not be deleted.", "INTERNAL");
  }
}