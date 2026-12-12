import { AsyncLocalStorage } from "node:async_hooks";
import { Webhooks } from "@dodopayments/nextjs";
import type { NextRequest } from "next/server";
import { applyIncomingWebhook } from "@/lib/billing/apply";
import type { BillingData } from "@/lib/billing/plan";
import { reportError } from "@/lib/errors";

const webhookIds = new AsyncLocalStorage<string>();

const handler = Webhooks({
  webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY ?? "",
  onPayload: async (payload) => {
    const data = payload.data as BillingData;
    await applyIncomingWebhook(webhookIds.getStore() ?? "", { type: payload.type, data });
  },
});

export async function POST(request: NextRequest) {
  try {
    const webhookId = request.headers.get("webhook-id") ?? "";
    return await webhookIds.run(webhookId, () => handler(request));
  } catch (error) {
    reportError(error, { route: "dodo_webhook" });
    return new Response("Webhook could not be processed.", { status: 500 });
  }
}
