import { canInvite } from "@bo/shared";
import { dodoClient, proProductId } from "@/lib/billing/client";
import { AppError, errorResponse } from "@/lib/errors";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export async function POST(request: Request) {
  try {
    const context = await getTenantContext();
    if (!canInvite(context.role)) {
      throw new AppError("FORBIDDEN", "Only owners and admins can upgrade.");
    }
    const configured = process.env["DODO_PAYMENTS_RETURN_URL"]?.trim();
    const origin = new URL(request.url).origin;
    const returnUrl = configured || `${origin}/app/settings/billing?status=success`;
    const session = await dodoClient().checkoutSessions.create({
      product_cart: [{ product_id: proProductId(), quantity: 1 }],
      customer: { email: context.user.email ?? "", name: context.user.user_metadata.display_name ?? context.user.email ?? "Owner" },
      return_url: returnUrl,
      metadata: { tenant_id: context.tenantId },
    });
    if (!session.checkout_url) {
      throw new AppError("PROVIDER_ERROR", "Checkout could not be started.");
    }
    console.info(
      JSON.stringify({
        event: "dodo_checkout",
        sessionId: session.session_id,
        tenantId: context.tenantId,
        environment: process.env["DODO_PAYMENTS_ENVIRONMENT"] === "live_mode" ? "live_mode" : "test_mode",
      }),
    );
    return Response.json({ checkout_url: session.checkout_url });
  } catch (error) {
    if (error instanceof TenantAccessError) {
      return errorResponse(new AppError(error.code === "UNAUTHENTICATED" ? "UNAUTHENTICATED" : "FORBIDDEN"));
    }
    return errorResponse(error instanceof AppError ? error : new AppError("PROVIDER_ERROR", "Checkout could not be started."));
  }
}
