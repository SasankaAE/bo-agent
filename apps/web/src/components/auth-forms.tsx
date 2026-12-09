"use client";

import { useActionState } from "react";
import { sendMagicLink, signIn, signUp } from "@/actions/auth";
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

export function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(signIn, idleState);
  const [magic, magicAction, magicPending] = useActionState(sendMagicLink, idleState);

  return (
    <div className="space-y-8">
      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={nextPath} />
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        <Status message={"message" in state ? state.message : undefined} status={state.status} />
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </form>
      <form action={magicAction} className="space-y-4 border-t border-border pt-6">
        <input type="hidden" name="next" value={nextPath} />
        <div className="space-y-2">
          <Label htmlFor="magic-email">Email me a sign-in link</Label>
          <Input id="magic-email" name="email" type="email" autoComplete="email" required />
        </div>
        <Status message={"message" in magic ? magic.message : undefined} status={magic.status} />
        <Button type="submit" variant="outline" disabled={magicPending}>
          {magicPending ? "Sending" : "Send magic link"}
        </Button>
      </form>
    </div>
  );
}

export function SignupForm({ nextPath }: { nextPath: string }) {
  const [state, action, pending] = useActionState(signUp, idleState);

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <div className="space-y-2">
        <Label htmlFor="displayName">Display name</Label>
        <Input id="displayName" name="displayName" autoComplete="name" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>
      <Status message={"message" in state ? state.message : undefined} status={state.status} />
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account" : "Create account"}
      </Button>
    </form>
  );
}
