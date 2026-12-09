import Link from "next/link";
import { notFound } from "next/navigation";
import { tenantIdSchema } from "@bo/shared";
import { acceptInvite } from "@/actions/tenant";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/tenant";
import { relatedName } from "@/lib/utils";

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const parsed = tenantIdSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
  }

  const supabase = await createClient();
  const { data: invite } = await supabase
    .from("invites")
    .select("id, email, role, status, tenants(name)")
    .eq("id", parsed.data)
    .maybeSingle();

  const { data: profile } = await supabase
    .from("profiles")
    .select("email")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <Card>
        <h1 className="text-2xl font-semibold">Workspace invite</h1>
        {!invite || invite.status !== "pending" ? (
          <p className="mt-3 text-sm text-muted-foreground">
            This invite is unavailable. It may have expired, been revoked, or belong to another email.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              Join {relatedName(invite.tenants)} as {invite.role}. This invite is for {invite.email}.
              You are signed in as {profile?.email ?? user.email}.
            </p>
            {query.error ? (
              <p className="text-sm text-destructive">The invite could not be accepted.</p>
            ) : null}
            {profile?.email === invite.email ? (
              <form action={acceptInvite}>
                <input type="hidden" name="inviteId" value={invite.id} />
                <Button type="submit">Accept invite</Button>
              </form>
            ) : (
              <p className="text-sm text-destructive">
                Sign in with {invite.email} to accept.{" "}
                <Link className="text-primary" href={`/login?next=/invite/${invite.id}`}>
                  Switch account
                </Link>
              </p>
            )}
          </div>
        )}
      </Card>
    </main>
  );
}
