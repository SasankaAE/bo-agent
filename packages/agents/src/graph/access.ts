import { canInvite, type MemberRole } from "@bo/shared";
import { decisionResumeSchema } from "./resume";

export function graphThreadId(tenantId: string, chatThreadId: string): string {
  return `${tenantId}:${chatThreadId}`;
}

export function assertThreadAccess(input: {
  row: { tenant_id: string; user_id: string } | null;
  tenantId: string;
  userId: string;
  role: MemberRole;
}): { ok: true } | { ok: false; error: "not_found" } {
  const row = input.row;
  if (!row || row.tenant_id !== input.tenantId) return { ok: false, error: "not_found" };
  if (row.user_id !== input.userId && input.role !== "owner" && input.role !== "admin") {
    return { ok: false, error: "not_found" };
  }
  return { ok: true };
}

/** Checked before `Command({ resume })` so a forbidden caller does not consume the interrupt. */
export function resumeAllowed(
  interruptType: string,
  role: MemberRole,
  resume: unknown,
): { ok: true } | { ok: false; error: string } {
  if (interruptType === "approve_plan") {
    const parsed = decisionResumeSchema.safeParse(resume);
    if (!parsed.success) return { ok: false, error: "That decision was not valid." };
    if (parsed.data.decision !== "expired" && !canInvite(role)) {
      return { ok: false, error: "Only owners and admins can decide a proposal." };
    }
  }
  return { ok: true };
}
