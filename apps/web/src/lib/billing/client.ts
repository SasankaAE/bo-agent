import DodoPayments from "dodopayments";

export function dodoClient() {
  const bearerToken = process.env.DODO_PAYMENTS_API_KEY;
  if (!bearerToken) {
    throw new Error("Dodo Payments is not configured.");
  }
  const environment = process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode";
  return new DodoPayments({ bearerToken, environment });
}

export function proProductId() {
  const productId = process.env.DODO_PRO_PRODUCT_ID;
  if (!productId) throw new Error("Dodo Payments is not configured.");
  return productId;
}
