import { claimWebhook, tenantIdForSubscription, updateTenantSubscription } from "@/inngest/admin-db";
import { patchForEvent, tenantFromMetadata, type BillingData } from "@/lib/billing/plan";

export async function applyIncomingWebhook(webhookId: string, payload: { type: string; data: BillingData }) {
  if (!webhookId) {
    throw new Error("missing webhook id");
  }
  const claimed = await claimWebhook(webhookId, payload.type);
  if (!claimed) return;
  const patch = patchForEvent(payload.type, payload.data, new Date());
  if (!patch) return;
  let tenantId = tenantFromMetadata(payload.data);
  if (!tenantId && payload.data.subscription_id) {
    tenantId = await tenantIdForSubscription(payload.data.subscription_id);
  }
  if (!tenantId) {
    console.info("webhook_ignored", { type: payload.type, webhookId });
    return;
  }
  await updateTenantSubscription(tenantId, patch);
}
