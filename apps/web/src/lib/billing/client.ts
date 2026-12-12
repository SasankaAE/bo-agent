import DodoPayments from "dodopayments";
import { AppError } from "@/lib/errors";

function billingEnv(name: string) {
  return process.env[name]?.trim() ?? "";
}

export function dodoClient() {
  const bearerToken = billingEnv("DODO_PAYMENTS_API_KEY");
  if (!bearerToken) {
    throw new AppError("PROVIDER_ERROR", "DODO_PAYMENTS_API_KEY is not set.");
  }
  const environment = billingEnv("DODO_PAYMENTS_ENVIRONMENT") === "live_mode" ? "live_mode" : "test_mode";
  return new DodoPayments({ bearerToken, environment });
}

export function proProductId() {
  const productId = billingEnv("DODO_PRO_PRODUCT_ID");
  if (!productId) throw new AppError("PROVIDER_ERROR", "DODO_PRO_PRODUCT_ID is not set.");
  return productId;
}
