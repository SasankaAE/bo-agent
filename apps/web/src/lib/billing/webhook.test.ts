import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyIncomingWebhook, type BillingStore } from "./apply";
import type { SubscriptionPatch } from "./plan";
import { receiveDodoWebhook } from "./webhook-request";

const tenant = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const secretBytes = Buffer.from("dodo-test-webhook-secret!!");
const webhookKey = `whsec_${secretBytes.toString("base64")}`;

function sign(webhookId: string, timestamp: number, body: string) {
  const digest = createHmac("sha256", secretBytes).update(`${webhookId}.${timestamp}.${body}`).digest("base64");
  return `v1,${digest}`;
}

function subscriptionActiveBody() {
  const at = "2026-12-12T00:00:00.000Z";
  return JSON.stringify({
    business_id: "bus_test",
    type: "subscription.active",
    timestamp: at,
    data: {
      payload_type: "Subscription",
      addons: [],
      billing: { city: null, country: "US", state: null, street: null, zipcode: null },
      brand_id: "brand_test",
      cancel_at_next_billing_date: false,
      created_at: at,
      credit_entitlement_cart: [],
      currency: "USD",
      customer: { customer_id: "cus_1", email: "owner@example.com", name: "Owner" },
      metadata: { tenant_id: tenant },
      meter_credit_entitlement_cart: [],
      meters: [],
      next_billing_date: "2027-01-12T00:00:00.000Z",
      on_demand: false,
      payment_frequency_count: 1,
      payment_frequency_interval: "Month",
      previous_billing_date: at,
      product_id: "pdt_pro",
      quantity: 1,
      recurring_pre_tax_amount: 2000,
      status: "active",
      subscription_id: "sub_1",
      subscription_period_count: 1,
      subscription_period_interval: "Month",
      tax_inclusive: false,
      trial_period_days: 0,
    },
  });
}

function memoryStore(): BillingStore & { plans: Map<string, string>; processed: string[]; saves: number } {
  const plans = new Map<string, string>();
  const processed: string[] = [];
  const store = {
    plans,
    processed,
    saves: 0,
    async isProcessed(webhookId: string) {
      return processed.includes(webhookId);
    },
    async markProcessed(webhookId: string) {
      processed.push(webhookId);
    },
    async tenantForSubscription() {
      return null;
    },
    async tenantForCustomer() {
      return null;
    },
    async saveSubscription(tenantId: string, patch: SubscriptionPatch) {
      store.saves += 1;
      plans.set(tenantId, patch.plan ?? "free");
    },
  };
  return store;
}

async function post(webhookId: string, body: string, store: BillingStore) {
  const timestamp = Math.floor(Date.now() / 1000);
  const request = new Request("https://bo-agent.example/api/webhook/dodo-payments", {
    method: "POST",
    headers: {
      "webhook-id": webhookId,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": sign(webhookId, timestamp, body),
      "content-type": "application/json",
    },
    body,
  });
  return receiveDodoWebhook(request, webhookKey, (id, payload) => applyIncomingWebhook(id, payload, store));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("signed Dodo webhooks", () => {
  it("sets the tenant to pro and ignores a duplicate webhook id", async () => {
    const store = memoryStore();
    const body = subscriptionActiveBody();
    const first = await post("msg_1", body, store);
    const second = await post("msg_1", body, store);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(store.plans.get(tenant)).toBe("pro");
    expect(store.saves).toBe(1);
    expect(store.processed).toEqual(["msg_1"]);
  });

  it("returns 500 and does not mark a webhook processed when the database update fails", async () => {
    const store = memoryStore();
    store.saveSubscription = async () => {
      throw new Error("subscription write failed: 42703 column does not exist");
    };
    const response = await post("msg_fail", subscriptionActiveBody(), store);
    expect(response.status).toBe(500);
    expect(store.processed).toEqual([]);
  });

  it("logs and ignores an unknown tenant", async () => {
    const store = memoryStore();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = subscriptionActiveBody().replace(tenant, "not-a-tenant");
    const response = await post("msg_unknown", body, store);
    expect(response.status).toBe(200);
    expect(store.saves).toBe(0);
    expect(store.processed).toEqual(["msg_unknown"]);
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0])).toContain("unresolved");
  });
});
