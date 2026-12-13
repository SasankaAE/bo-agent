"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  actionFailure,
  budgetInputMessage,
  budgetInputSchema,
  budgetLineInputSchema,
  canInvite,
  canWrite,
  defaultCategories,
  plans,
  type ActionError,
  type ActionResult,
  type ImportResult,
} from "@bo/shared";
import { categorizeTransactions, completeObject, embedText, supabaseAgentStore } from "@bo/agents";
import { importTransactions } from "@bo/db/import";
import { inngest } from "@/inngest/client";
import { createClient } from "@/lib/supabase/server";
import { loadPlan } from "@/lib/quota";
import { getTenantContext } from "@/lib/tenant";

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

async function writer(): Promise<{ ok: true; context: Awaited<ReturnType<typeof getTenantContext>> } | { ok: false; error: ActionError }> {
  const context = await getTenantContext();
  if (!canWrite(context.role)) {
    return { ok: false, error: { code: "FORBIDDEN", message: "Viewers cannot change workspace data." } };
  }
  return { ok: true, context };
}

async function audit(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
  action: string,
  entity: string,
  entityId: string,
  metadata: Record<string, string | number>,
) {
  await supabase.rpc("record_audit", {
    p_tenant: tenantId,
    p_action: action,
    p_entity: entity,
    p_entity_id: entityId,
    p_metadata: metadata,
  });
}

export async function importCsvTransactions(input: {
  currency: string;
  rows: {
    row: number;
    occurredOn: string;
    description: string;
    amountCents: number;
    category: string | null;
    categorySource: "import" | "user" | "agent" | null;
  }[];
}): Promise<ActionResult<ImportResult>> {
  const access = await writer();
  if (!access.ok) return access;
  const plan = await loadPlan(access.context.tenantId, new Date(), "request");
  if (input.rows.length > plans[plan].importRows) {
    return actionFailure(`Imports on the ${plan} plan are limited to ${plans[plan].importRows.toLocaleString("en-US")} rows.`, "QUOTA_EXCEEDED");
  }

  const supabase = await createClient();
  try {
    const result = await importTransactions(
      supabase,
      access.context.tenantId,
      access.context.user.id,
      input.rows.map((row) => ({ ...row, currency: input.currency })),
      input.currency,
    );
    await audit(supabase, access.context.tenantId, "import", "transactions", "", {
      inserted: result.inserted,
      duplicates: result.duplicates,
      errors: result.errors.length,
    });
    revalidatePath("/app");
    revalidatePath("/app/transactions");
    if (process.env.INNGEST_EVENT_KEY && result.inserted > 0) {
      await inngest.send({
        name: "budget/categorize.requested",
        data: { tenantId: access.context.tenantId, key: `import-${access.context.tenantId}-${result.inserted}` },
      });
    }
    return { ok: true, data: result };
  } catch {
    return actionFailure("The import could not be saved.", "INTERNAL");
  }
}

export async function createBudget(_prev: ActionResult<{ id: string }> | undefined, formData: FormData) {
  const access = await writer();
  if (!access.ok) return access;
  const parsed = budgetInputSchema.safeParse({
    name: text(formData.get("name")),
    periodStart: text(formData.get("periodStart")),
    periodEnd: text(formData.get("periodEnd")),
    currency: text(formData.get("currency")) || "USD",
  });
  if (!parsed.success) return actionFailure(budgetInputMessage(parsed.error));

  const supabase = await createClient();
  const created = await supabase
    .from("budgets")
    .insert({
      tenant_id: access.context.tenantId,
      name: parsed.data.name,
      period_start: parsed.data.periodStart,
      period_end: parsed.data.periodEnd,
      currency: parsed.data.currency,
      created_by: access.context.user.id,
    })
    .select("id")
    .single();
  if (created.error || !created.data) return actionFailure("Could not create the budget.", "INTERNAL");

  const lines = defaultCategories.map((category) => ({
    tenant_id: access.context.tenantId,
    budget_id: created.data.id,
    category,
    amount_cents: 0,
    locked: false,
  }));
  await supabase.from("budget_lines").insert(lines);
  await audit(supabase, access.context.tenantId, "create", "budgets", created.data.id, {
    name: parsed.data.name,
  });
  revalidatePath("/app/budgets");
  return { ok: true as const, data: { id: created.data.id } };
}

export async function updateBudget(
  _prev: ActionResult<{ id: string }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const access = await writer();
  if (!access.ok) return access;
  const id = text(formData.get("id"));
  const parsed = budgetInputSchema.safeParse({
    name: text(formData.get("name")),
    periodStart: text(formData.get("periodStart")),
    periodEnd: text(formData.get("periodEnd")),
    currency: text(formData.get("currency")) || "USD",
  });
  if (!parsed.success) return actionFailure(budgetInputMessage(parsed.error));

  const supabase = await createClient();
  const updated = await supabase
    .from("budgets")
    .update({
      name: parsed.data.name,
      period_start: parsed.data.periodStart,
      period_end: parsed.data.periodEnd,
      currency: parsed.data.currency,
    })
    .eq("id", id)
    .eq("tenant_id", access.context.tenantId)
    .select("id")
    .maybeSingle();
  if (updated.error || !updated.data) return actionFailure("Could not update the budget.", "INTERNAL");
  await audit(supabase, access.context.tenantId, "update", "budgets", id, { name: parsed.data.name });
  revalidatePath("/app/budgets");
  revalidatePath(`/app/budgets/${id}`);
  return { ok: true, data: { id } };
}

export async function deleteBudget(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const context = await getTenantContext();
  if (!canInvite(context.role)) {
    return actionFailure("Only owners and admins can delete a budget.", "FORBIDDEN");
  }
  const id = text(formData.get("id"));
  const supabase = await createClient();
  const removed = await supabase.from("budgets").delete().eq("id", id).eq("tenant_id", context.tenantId).select("id");
  if (removed.error || !removed.data?.length) return actionFailure("Could not delete the budget.", "INTERNAL");
  await audit(supabase, context.tenantId, "delete", "budgets", id, {});
  revalidatePath("/app/budgets");
  return { ok: true, data: { id } };
}

export async function saveBudgetLine(input: {
  id?: string;
  budgetId: string;
  category: string;
  amountCents: number;
  locked: boolean;
}): Promise<ActionResult<{ id: string }>> {
  const access = await writer();
  if (!access.ok) return access;
  const parsed = budgetLineInputSchema.safeParse(input);
  if (!parsed.success) return actionFailure("Enter a category and a whole-cent amount.");

  const supabase = await createClient();
  if (input.id) {
    const updated = await supabase
      .from("budget_lines")
      .update({
        category: parsed.data.category,
        amount_cents: parsed.data.amountCents,
        locked: parsed.data.locked,
      })
      .eq("id", input.id)
      .eq("tenant_id", access.context.tenantId)
      .select("id")
      .maybeSingle();
    if (updated.error || !updated.data) return actionFailure("Could not update that line.", "INTERNAL");
    await audit(supabase, access.context.tenantId, "update", "budget_lines", input.id, {
      category: parsed.data.category,
      amount_cents: parsed.data.amountCents,
    });
    revalidatePath(`/app/budgets/${parsed.data.budgetId}`);
    revalidatePath("/app");
    return { ok: true, data: { id: input.id } };
  }

  const created = await supabase
    .from("budget_lines")
    .insert({
      tenant_id: access.context.tenantId,
      budget_id: parsed.data.budgetId,
      category: parsed.data.category,
      amount_cents: parsed.data.amountCents,
      locked: parsed.data.locked,
    })
    .select("id")
    .single();
  if (created.error || !created.data) return actionFailure("Could not add that line.", "INTERNAL");
  await audit(supabase, access.context.tenantId, "create", "budget_lines", created.data.id, {
    category: parsed.data.category,
    amount_cents: parsed.data.amountCents,
  });
  revalidatePath(`/app/budgets/${parsed.data.budgetId}`);
  return { ok: true, data: { id: created.data.id } };
}

export async function deleteBudgetLine(input: { id: string; budgetId: string }): Promise<ActionResult<{ id: string }>> {
  const access = await writer();
  if (!access.ok) return access;
  const supabase = await createClient();
  const removed = await supabase
    .from("budget_lines")
    .delete()
    .eq("id", input.id)
    .eq("tenant_id", access.context.tenantId)
    .select("id");
  if (removed.error || !removed.data?.length) return actionFailure("Could not remove that line.", "INTERNAL");
  await audit(supabase, access.context.tenantId, "delete", "budget_lines", input.id, {});
  revalidatePath(`/app/budgets/${input.budgetId}`);
  return { ok: true, data: { id: input.id } };
}

export async function setTransactionCategory(input: {
  ids: string[];
  category: string;
}): Promise<ActionResult<{ updated: number }>> {
  const access = await writer();
  if (!access.ok) return access;
  const category = z.string().trim().min(1).max(80).safeParse(input.category);
  if (!category.success || input.ids.length === 0 || input.ids.length > 50) {
    return actionFailure("Choose a category for up to 50 transactions.");
  }

  const supabase = await createClient();
  const rows = await supabase
    .from("transactions")
    .select("id, description")
    .eq("tenant_id", access.context.tenantId)
    .in("id", input.ids);
  if (rows.error || !rows.data?.length) return actionFailure("Those transactions are not in this workspace.", "NOT_FOUND");

  const updated = await supabase
    .from("transactions")
    .update({ category: category.data, category_source: "user" })
    .eq("tenant_id", access.context.tenantId)
    .in(
      "id",
      rows.data.map((row) => row.id),
    );
  if (updated.error) return actionFailure("Could not update the category.", "INTERNAL");

  for (const row of rows.data) {
    const description = row.description.toLowerCase();
    await supabase.from("category_memory").upsert(
      {
        tenant_id: access.context.tenantId,
        description,
        category: category.data,
        embedding: null,
      },
      { onConflict: "tenant_id,description" },
    );
    try {
      const vector = await embedText(description);
      await supabase
        .from("category_memory")
        .update({ embedding: `[${vector.join(",")}]` })
        .eq("tenant_id", access.context.tenantId)
        .eq("description", description);
    } catch {
      if (process.env.INNGEST_EVENT_KEY) {
        await inngest.send({
          name: "budget/embeddings.requested",
          data: { tenantId: access.context.tenantId, key: `embed-${access.context.tenantId}` },
        });
      }
    }
  }
  await audit(supabase, access.context.tenantId, "update", "transactions", "", {
    count: rows.data.length,
  });
  revalidatePath("/app/transactions");
  revalidatePath("/app");
  return { ok: true, data: { updated: rows.data.length } };
}

export async function autoCategorize(): Promise<void> {
  const access = await writer();
  if (!access.ok) return;
  const supabase = await createClient();
  await categorizeTransactions({
    tenantId: access.context.tenantId,
    userId: access.context.user.id,
    role: access.context.role,
    today: new Date().toISOString().slice(0, 10),
    db: supabaseAgentStore(supabase, access.context.tenantId, access.context.user.id),
    completeObject,
  });
  revalidatePath("/app/transactions");
}
