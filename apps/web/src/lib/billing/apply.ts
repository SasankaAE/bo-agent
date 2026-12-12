import {
  rememberWebhook,
  tenantIdForCustomer,
  tenantIdForSubscription,
  updateTenantSubscription,
  webhookProcessed,
} from "../../inngest/admin-db";
import { patchForEvent, tenantFromMetadata, type BillingData, type SubscriptionPatch } from "./plan";

export type BillingStore = {
  isProcessed(webhookId: string): Promise<boolean>;
  markProcessed(webhookId: string, type: string): Promise<void>;
  tenantForSubscription(subscriptionId: string): Promise<string | null>;
  tenantForCustomer(customerId: string): Promise<string | null>;
  saveSubscription(tenantId: string, patch: SubscriptionPatch): Promise<void>;
};

const databaseStore: BillingStore = {
  isProcessed: webhookProcessed,
  markProcessed: rememberWebhook,
  tenantForSubscription: tenantIdForSubscription,
  tenantForCustomer: tenantIdForCustomer,
  saveSubscription: updateTenantSubscription,
};

function billingLog(fields: Record<string, string | null>) {
  console.info(JSON.stringify({ event: "dodo_webhook", ...fields }));
}

export async function applyIncomingWebhook(
  webhookId: string,
  payload: { type: string; data: BillingData },
  store: BillingStore = databaseStore,
) {
  if (!webhookId) {
    throw new Error("missing webhook id");
  }
  if (await store.isProcessed(webhookId)) {
    billingLog({ stage: "duplicate", webhookId, type: payload.type });
    return;
  }
  const patch = patchForEvent(payload.type, payload.data, new Date());
  if (!patch) {
    billingLog({ stage: "ignored", webhookId, type: payload.type, reason: "unhandled_event" });
    await store.markProcessed(webhookId, payload.type);
    return;
  }
  const subscriptionId = payload.data.subscription_id || null;
  const customerId = payload.data.customer?.customer_id ?? null;
  let tenantId = tenantFromMetadata(payload.data);
  let resolvedBy = tenantId ? "metadata" : "";
  if (!tenantId && subscriptionId) {
    tenantId = await store.tenantForSubscription(subscriptionId);
    if (tenantId) resolvedBy = "subscription_id";
  }
  if (!tenantId && customerId) {
    tenantId = await store.tenantForCustomer(customerId);
    if (tenantId) resolvedBy = "customer_id";
  }
  if (!tenantId) {
    console.warn(
      JSON.stringify({
        event: "dodo_webhook",
        stage: "unresolved",
        webhookId,
        type: payload.type,
        subscriptionId,
        customerId,
      }),
    );
    await store.markProcessed(webhookId, payload.type);
    return;
  }
  billingLog({ stage: "tenant_resolved", webhookId, type: payload.type, tenantId, resolvedBy });
  await store.saveSubscription(tenantId, patch);
  await store.markProcessed(webhookId, payload.type);
  billingLog({
    stage: "updated",
    webhookId,
    type: payload.type,
    tenantId,
    plan: patch.plan ?? "",
    status: patch.status,
  });
}
