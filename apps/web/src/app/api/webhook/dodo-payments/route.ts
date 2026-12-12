import { AsyncLocalStorage } from "node:async_hooks";
import { Webhooks } from "@dodopayments/nextjs";
import type { NextRequest } from "next/server";
import { applyIncomingWebhook } from "@/lib/billing/apply";
import type { BillingData } from "@/lib/billing/plan";
import { reportError } from "@/lib/errors";

const webhookIds = new AsyncLocalStorage<string>();

export async function POST(request: NextRequest) {
  const webhookKey = process.env["DODO_PAYMENTS_WEBHOOK_KEY"]?.trim();
  if (!webhookKey) {
    return Response.json({ message: "Webhook signing secret is not configured." }, { status: 500 });
  }
  const handler = Webhooks({
    webhookKey,
    onPayload: async (payload) => {
      const data = payload.data as BillingData;
      await applyIncomingWebhook(webhookIds.getStore() ?? "", { type: payload.type, data });
    },
  });
  try {
    const webhookId = request.headers.get("webhook-id") ?? "";
    return await webhookIds.run(webhookId, () => handler(request));
  } catch (error) {
    reportError(error, { route: "dodo_webhook" });
    return Response.json({ message: "Webhook could not be processed." }, { status: 500 });
  }
}
