"use server";

import { redirect } from "next/navigation";
import { loginSchema, magicLinkSchema, safeNextPath, signupSchema } from "@bo/shared";
import { idleState, type ActionState } from "@/lib/action-state";
import { requestOrigin } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";

function field(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function signIn(_prev: ActionState = idleState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { status: "error", message: "Email or password is incorrect." };
  }

  redirect(safeNextPath(field(formData, "next")));
}

export async function signUp(_prev: ActionState = idleState, formData: FormData): Promise<ActionState> {
  const parsed = signupSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
    displayName: field(formData, "displayName"),
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Use a valid email, a display name, and a password of at least 8 characters.",
    };
  }

  const supabase = await createClient();
  const origin = await requestOrigin();
  const next = safeNextPath(field(formData, "next"));
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    return { status: "error", message: "Could not create the account. Try a different email." };
  }

  if (!data.session) {
    return {
      status: "success",
      message: "Check your email to confirm the account, then sign in.",
    };
  }

  redirect(next);
}

export async function sendMagicLink(
  _prev: ActionState = idleState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = magicLinkSchema.safeParse({ email: field(formData, "email") });
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email." };
  }

  const supabase = await createClient();
  const origin = await requestOrigin();
  const next = safeNextPath(field(formData, "next"));
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    return { status: "error", message: "Could not send the sign-in link." };
  }

  return { status: "success", message: "Check your email for a sign-in link." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
