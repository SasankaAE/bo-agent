import Link from "next/link";
import { canInvite } from "@bo/shared";
import { revokeInvite } from "@/actions/tenant";
import { InviteForm } from "@/components/workspace-forms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { guardTenantPage } from "@/actions/tenant";
import { createClient } from "@/lib/supabase/server";

type ProfileEmbed = { display_name: string; email: string } | { display_name: string; email: string }[] | null;

function profileOf(value: ProfileEmbed) {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value;
}

export default async function DashboardPage() {
  const context = await guardTenantPage();
  const supabase = await createClient();

  const [{ data: tenant }, { data: subscription }, { data: members }, { data: invites }] =
    await Promise.all([
      supabase.from("tenants").select("name").eq("id", context.tenantId).maybeSingle(),
      supabase.from("subscriptions").select("plan, status").eq("tenant_id", context.tenantId).maybeSingle(),
      supabase
        .from("memberships")
        .select("id, role, profiles(display_name, email)")
        .eq("tenant_id", context.tenantId),
      supabase
        .from("invites")
        .select("id, email, role, expires_at")
        .eq("tenant_id", context.tenantId)
        .eq("status", "pending"),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">{tenant?.name ?? "Workspace"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You are {context.role}. Plan: {subscription?.plan ?? "free"} ({subscription?.status ?? "active"}).
        </p>
      </div>

      <Card>
        <h2 className="text-lg font-medium">People</h2>
        <ul className="mt-4 space-y-2 text-sm">
          {(members ?? []).map((member) => {
            const profile = profileOf(member.profiles);
            return (
              <li key={member.id} className="flex justify-between gap-4">
                <span>{profile?.display_name ?? "Member"}</span>
                <span className="text-muted-foreground">
                  {profile?.email} · {member.role}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      {canInvite(context.role) ? (
        <Card>
          <h2 className="text-lg font-medium">Invite a teammate</h2>
          <p className="mt-2 mb-4 text-sm text-muted-foreground">
            This stores a pending invite. Email delivery is not wired up yet, so share the link that
            appears after you save it. The invitee must sign in with that email.
          </p>
          <InviteForm />
          <ul className="mt-6 space-y-3 text-sm">
            {(invites ?? []).map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  {invite.email} · {invite.role} ·{" "}
                  <Link className="text-primary" href={`/invite/${invite.id}`}>
                    /invite/{invite.id}
                  </Link>
                </span>
                <form action={revokeInvite}>
                  <input type="hidden" name="inviteId" value={invite.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Revoke
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
