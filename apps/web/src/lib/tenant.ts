import { cookies } from "next/headers";
import type { User } from "@supabase/supabase-js";
import { TENANT_COOKIE, parseMemberRole, tenantIdSchema, type MemberRole } from "@bo/shared";
import { createClient } from "@/lib/supabase/server";

export class TenantAccessError extends Error {
  readonly code: "UNAUTHENTICATED" | "NO_TENANT" | "FORBIDDEN";

  constructor(code: "UNAUTHENTICATED" | "NO_TENANT" | "FORBIDDEN") {
    super(code);
    this.code = code;
  }
}

export type TenantContext = {
  user: User;
  tenantId: string;
  role: MemberRole;
};

export async function requireUser(): Promise<User> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new TenantAccessError("UNAUTHENTICATED");
  }
  return user;
}

export async function getTenantContext(): Promise<TenantContext> {
  const user = await requireUser();
  const cookieStore = await cookies();
  const parsedId = tenantIdSchema.safeParse(cookieStore.get(TENANT_COOKIE)?.value);
  if (!parsedId.success) {
    throw new TenantAccessError("NO_TENANT");
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("role")
    .eq("tenant_id", parsedId.data)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    throw new TenantAccessError("NO_TENANT");
  }

  const role = parseMemberRole(data.role);
  if (!role) {
    throw new TenantAccessError("FORBIDDEN");
  }

  return { user, tenantId: parsedId.data, role };
}

export async function setActiveTenant(tenantId: string) {
  const cookieStore = await cookies();
  cookieStore.set(TENANT_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 400,
  });
}
