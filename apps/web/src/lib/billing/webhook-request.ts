import { Webhooks } from "@dodopayments/nextjs";
import type { NextRequest } from "next/server";
import { applyIncomingWebhook } from "./apply";
import type { BillingData } from "./plan";
import { reportError } from "../errors";

function webhookLog(fields: Record<string, string | number | boolean | null>) {
  console.info(JSON.stringify({ event: "dodo_webhook", ...fields }));
}

export async function receiveDodoWebhook(
  request: Request,
  webhookKey: string,
  apply: (webhookId: string, payload: { type: string; data: BillingData }) => Promise<void> = applyIncomingWebhook,
): Promise<Response> {
  const webhookId = request.headers.get("webhook-id") ?? "";
  webhookLog({
    stage: "received",
    webhookId,
    hasSignature: Boolean(request.headers.get("webhook-signature")),
    hasTimestamp: Boolean(request.headers.get("webhook-timestamp")),
  });
  if (!webhookKey) {
    webhookLog({ stage: "rejected", webhookId, reason: "missing_webhook_key", signature: "skipped" });
    return Response.json({ message: "Webhook signing secret is not configured." }, { status: 500 });
  }
  const handler = Webhooks({
    webhookKey,
    onPayload: async (payload) => {
      webhookLog({
        stage: "verified",
        webhookId,
        type: payload.type,
        signature: "passed",
        handler: "onPayload",
      });
      await apply(webhookId, { type: payload.type, data: payload.data as BillingData });
    },
  });
  try {
    const response = await handler(request as NextRequest);
    if (response.status === 401) {
      webhookLog({ stage: "verified", webhookId, signature: "failed", status: response.status });
    }
    return response;
  } catch (error) {
    reportError(error, { route: "dodo_webhook" });
    const message = error instanceof Error ? error.message : "webhook failed";
    webhookLog({ stage: "failed", webhookId, status: 500, reason: message.slice(0, 200) });
    return Response.json({ message: "Webhook could not be processed." }, { status: 500 });
  }
}
