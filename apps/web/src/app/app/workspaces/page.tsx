import { acceptInvite } from "@/actions/tenant";
import { CreateWorkspaceForm } from "@/components/workspace-forms";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/tenant";
import { relatedName } from "@/lib/utils";

export default async function WorkspacesPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("email")
    .eq("id", user.id)
    .maybeSingle();

  const [{ data: memberships }, { data: invites }] = await Promise.all([
    supabase.from("memberships").select("tenant_id, role, tenants(name)").eq("user_id", user.id),
    supabase.from("invites").select("id, email, role, tenants(name)").eq("status", "pending"),
  ]);

  const incoming = (invites ?? []).filter((invite) => invite.email === profile?.email);
  const hasWorkspace = (memberships ?? []).length > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">
          {hasWorkspace ? "Workspaces" : "Create workspace"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {hasWorkspace
            ? "Switch from the header, or create another workspace."
            : "Your account has no workspace yet. Create one to continue."}
        </p>
      </div>

      <Card>
        <CreateWorkspaceForm />
      </Card>

      {incoming.length > 0 ? (
        <Card>
          <h2 className="text-lg font-medium">Invites for you</h2>
          <ul className="mt-4 space-y-3">
            {incoming.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3 text-sm">
                <span>
                  {relatedName(invite.tenants)} · {invite.role}
                </span>
                <form action={acceptInvite}>
                  <input type="hidden" name="inviteId" value={invite.id} />
                  <Button type="submit" size="sm">
                    Accept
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
