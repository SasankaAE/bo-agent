"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function BillingActions({
  plan,
  status,
  renewal,
  tokens,
  tokenLimit,
  canManage,
  hasCustomer,
  returned,
}: {
  plan: "free" | "pro";
  status: string;
  renewal: string | null;
  tokens: number;
  tokenLimit: number;
  canManage: boolean;
  hasCustomer: boolean;
  returned: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState(returned ? "Waiting for the payment to finish." : "");

  useEffect(() => {
    if (!returned || plan === "pro") return;
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      router.refresh();
      if (ticks >= 5) {
        window.clearInterval(timer);
        setMessage("If Pro does not appear, refresh this page in a moment.");
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [plan, returned, router]);

  async function upgrade() {
    setMessage("");
    const response = await fetch("/api/billing/checkout", { method: "POST" });
    const body = (await response.json()) as { checkout_url?: string; message?: string };
    if (!response.ok || !body.checkout_url) {
      setMessage(body.message ?? "Checkout could not be started.");
      return;
    }
    window.location.href = body.checkout_url;
  }

  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <p className="text-lg font-medium">{plan === "pro" ? "Pro" : "Free"} · {status}</p>
      <p className="text-sm text-muted-foreground">
        {tokens.toLocaleString("en-US")} of {tokenLimit.toLocaleString("en-US")} tokens this month.
      </p>
      {renewal ? <p className="text-sm">Renews or ends {new Date(renewal).toLocaleDateString()}.</p> : null}
      {message ? <p className="text-sm">{message}</p> : null}
      {canManage && plan === "free" ? <Button type="button" onClick={() => void upgrade()}>Upgrade</Button> : null}
      {canManage && plan === "pro" && hasCustomer ? <a className="text-primary" href="/api/billing/portal">Manage billing</a> : null}
    </section>
  );
}
