import type { NextRequest } from "next/server";
import { receiveDodoWebhook } from "@/lib/billing/webhook-request";

export async function POST(request: NextRequest) {
  return receiveDodoWebhook(request, process.env["DODO_PAYMENTS_WEBHOOK_KEY"]?.trim() ?? "");
}
