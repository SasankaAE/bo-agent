"use server";

import { redirect } from "next/navigation";
import { canInvite, inviteSchema, plans, tenantIdSchema, workspaceSchema } from "@bo/shared";
import { loadPlan } from "@/lib/quota";
import { idleState, type ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, requireUser, setActiveTenant, TenantAccessError } from "@/lib/tenant";

function field(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function createWorkspace(
  _prev: ActionState = idleState,
  formData: FormData,
): Promise<ActionState> {
  await requireUser();
  const parsed = workspaceSchema.safeParse({ name: field(formData, "name") });
  if (!parsed.success) {
    return { status: "error", message: "Workspace name must be 1-80 characters." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_tenant", {
    tenant_name: parsed.data.name,
  });
  const tenantId = tenantIdSchema.safeParse(data);
  if (error || !tenantId.success) {
    return { status: "error", message: "Could not create the workspace." };
  }

  await setActiveTenant(tenantId.data);
  redirect("/app");
}

export async function switchWorkspace(formData: FormData) {
  const user = await requireUser();
  const parsed = tenantIdSchema.safeParse(field(formData, "tenantId"));
  if (!parsed.success) {
    redirect("/app/workspaces");
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("memberships")
    .select("role")
    .eq("tenant_id", parsed.data)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!data) {
    redirect("/app/workspaces");
  }

  await setActiveTenant(parsed.data);
  redirect("/app");
}

export async function createInvite(
  _prev: ActionState = idleState,
  formData: FormData,
): Promise<ActionState> {
  const context = await getTenantContext();
  if (!canInvite(context.role)) {
    return { status: "error", message: "Only owners and admins can invite people." };
  }

  const parsed = inviteSchema.safeParse({
    email: field(formData, "email"),
    role: field(formData, "role"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Enter an email and a role of admin, member, or viewer." };
  }

  const supabase = await createClient();
  const plan = await loadPlan(context.tenantId, new Date(), "request");
  const [{ count: memberCount }, { count: inviteCount }] = await Promise.all([
    supabase.from("memberships").select("id", { count: "exact", head: true }).eq("tenant_id", context.tenantId),
    supabase.from("invites").select("id", { count: "exact", head: true }).eq("tenant_id", context.tenantId).eq("status", "pending"),
  ]);
  if ((memberCount ?? 0) + (inviteCount ?? 0) >= plans[plan].members) {
    return { status: "error", message: `The ${plan} plan allows ${plans[plan].members} people, including pending invites.` };
  }
  const { data, error } = await supabase
    .from("invites")
    .insert({
      tenant_id: context.tenantId,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      invited_by: context.user.id,
    })
    .select("id")
    .single();

  if (error || !data) {
    const duplicate = error?.code === "23505";
    return {
      status: "error",
      message: duplicate
        ? "A pending invite already exists for that email."
        : "Could not create the invite.",
    };
  }

  return {
    status: "success",
    message: `Invite stored. Share /invite/${data.id} with ${parsed.data.email}.`,
  };
}

export async function acceptInvite(formData: FormData) {
  await requireUser();
  const parsed = tenantIdSchema.safeParse(field(formData, "inviteId"));
  if (!parsed.success) {
    redirect("/app/workspaces");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invite", { invite_id: parsed.data });
  const tenantId = tenantIdSchema.safeParse(data);
  if (error || !tenantId.success) {
    redirect(`/invite/${parsed.data}?error=1`);
  }

  await setActiveTenant(tenantId.data);
  redirect("/app");
}

export async function revokeInvite(formData: FormData) {
  await getTenantContext();
  const parsed = tenantIdSchema.safeParse(field(formData, "inviteId"));
  if (!parsed.success) {
    return;
  }

  const supabase = await createClient();
  await supabase.rpc("revoke_invite", { invite_id: parsed.data });
  redirect("/app");
}

export async function guardTenantPage() {
  try {
    return await getTenantContext();
  } catch (error) {
    if (error instanceof TenantAccessError && error.code === "UNAUTHENTICATED") {
      redirect("/login");
    }
    if (error instanceof TenantAccessError) {
      redirect("/app/workspaces");
    }
    throw error;
  }
}
