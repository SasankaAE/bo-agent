import { NextResponse } from "next/server";
import { canInvite } from "@bo/shared";
import { dodoClient } from "@/lib/billing/client";
import { AppError } from "@/lib/errors";
import { requirePlan } from "@/lib/quota";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export async function GET() {
  try {
    const context = await getTenantContext();
    if (!canInvite(context.role)) {
      return NextResponse.json({ code: "FORBIDDEN", message: "Only owners and admins can manage billing." }, { status: 403 });
    }
    await requirePlan(context.tenantId, "pro");
    const supabase = await createClient();
    const subscription = await supabase
      .from("subscriptions")
      .select("dodo_customer_id")
      .eq("tenant_id", context.tenantId)
      .maybeSingle();
    const customerId = subscription.data?.dodo_customer_id;
    if (!customerId) {
      return NextResponse.json({ code: "NOT_FOUND", message: "This workspace has no billing profile yet." }, { status: 404 });
    }
    const session = await dodoClient().customers.customerPortal.create(customerId, {
      return_url: process.env["DODO_PAYMENTS_RETURN_URL"]?.trim() || undefined,
    });
    return NextResponse.redirect(session.link);
  } catch (error) {
    if (error instanceof TenantAccessError) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : 403;
      return NextResponse.json({ code: status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN", message: "Sign in required." }, { status });
    }
    if (error instanceof AppError) {
      const status = error.code === "PROVIDER_ERROR" ? 502 : error.code === "NOT_FOUND" ? 404 : 403;
      return NextResponse.json({ code: error.code, message: error.message, upgradeUrl: "/app/settings/billing" }, { status });
    }
    const reason = error instanceof Error ? error.message : "portal failed";
    console.info(JSON.stringify({ event: "dodo_portal", stage: "failed", reason: reason.slice(0, 200) }));
    return NextResponse.json({ code: "PROVIDER_ERROR", message: "Billing could not be opened." }, { status: 502 });
  }
}
