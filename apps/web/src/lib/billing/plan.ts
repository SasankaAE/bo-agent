const tenantIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BillingData = {
  metadata?: Record<string, unknown> | null;
  subscription_id?: string | null;
  payment_id?: string;
  status?: string;
  customer?: { customer_id?: string };
  next_billing_date?: Date | string | null;
};

export type SubscriptionPatch = {
  plan?: "free" | "pro";
  status: "active" | "canceled" | "on_hold" | "failed" | "expired";
  current_period_end?: string | null;
  grace_until?: string | null;
  dodo_customer_id?: string | null;
  dodo_subscription_id?: string | null;
};

const proEvents = new Set(["subscription.active", "subscription.renewed", "subscription.plan_changed", "payment.succeeded"]);
const graceMs = 3 * 24 * 60 * 60 * 1000;

function periodEnd(data: BillingData): string | null {
  const value = data.next_billing_date;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.length > 0) return value;
  return null;
}

export function tenantFromMetadata(data: BillingData): string | null {
  const value = data.metadata?.tenant_id;
  return typeof value === "string" && tenantIdPattern.test(value) ? value : null;
}

export function patchForEvent(type: string, data: BillingData, now: Date): SubscriptionPatch | null {
  const customerId = data.customer?.customer_id ?? null;
  const subscriptionId = data.subscription_id || null;
  const shared = {
    dodo_customer_id: customerId,
    dodo_subscription_id: subscriptionId,
    current_period_end: periodEnd(data),
  };
  if (proEvents.has(type)) {
    return { ...shared, plan: "pro", status: "active", grace_until: null };
  }
  if (type === "subscription.cancelled") {
    return { ...shared, plan: "pro", status: "canceled", grace_until: null };
  }
  if (type === "subscription.on_hold" || type === "subscription.failed" || type === "payment.failed") {
    return {
      ...shared,
      status: type === "payment.failed" ? "failed" : type === "subscription.failed" ? "failed" : "on_hold",
      grace_until: new Date(now.getTime() + graceMs).toISOString(),
    };
  }
  if (type === "subscription.expired") {
    return { ...shared, plan: "free", status: "expired", grace_until: null };
  }
  if (type === "subscription.updated" && data.status === "active") {
    return { ...shared, plan: "pro", status: "active", grace_until: null };
  }
  return null;
}

export type BillingState = {
  plan: "free" | "pro";
  status: string;
};

export function applyBillingEvent(input: {
  claimed: boolean;
  tenantId: string | null;
  type: string;
  data: BillingData;
  now: Date;
  current: BillingState;
}): BillingState & { changed: boolean; patch: SubscriptionPatch | null } {
  if (!input.claimed || !input.tenantId) {
    return { ...input.current, changed: false, patch: null };
  }
  const patch = patchForEvent(input.type, input.data, input.now);
  if (!patch) return { ...input.current, changed: false, patch: null };
  return {
    plan: patch.plan ?? input.current.plan,
    status: patch.status,
    changed: true,
    patch,
  };
}
