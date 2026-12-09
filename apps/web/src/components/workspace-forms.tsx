"use client";

import { useActionState } from "react";
import { createInvite, createWorkspace } from "@/actions/tenant";
import { idleState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function Status({ message, status }: { message?: string; status: string }) {
  if (!message || status === "idle") return null;
  return (
    <p className={status === "error" ? "text-sm text-destructive" : "text-sm text-primary"}>
      {message}
    </p>
  );
}

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspace, idleState);

  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="workspace-name">Workspace name</Label>
        <Input id="workspace-name" name="name" required maxLength={80} />
      </div>
      <Status message={"message" in state ? state.message : undefined} status={state.status} />
      <Button type="submit" disabled={pending}>
        {pending ? "Creating" : "Create workspace"}
      </Button>
    </form>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState(createInvite, idleState);

  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="invite-email">Email</Label>
        <Input id="invite-email" name="email" type="email" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="invite-role">Role</Label>
        <select
          id="invite-role"
          name="role"
          defaultValue="member"
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="admin">Admin</option>
          <option value="member">Member</option>
          <option value="viewer">Viewer</option>
        </select>
      </div>
      <Status message={"message" in state ? state.message : undefined} status={state.status} />
      <Button type="submit" disabled={pending}>
        {pending ? "Saving invite" : "Create invite"}
      </Button>
    </form>
  );
}
