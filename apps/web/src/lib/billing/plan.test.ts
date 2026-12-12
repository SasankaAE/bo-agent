import { describe, expect, it } from "vitest";
import { applyBillingEvent, patchForEvent } from "./plan";

const now = new Date("2026-12-12T00:00:00.000Z");
const tenant = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("billing webhooks", () => {
  it("turns an active subscription into pro", () => {
    const patch = patchForEvent("subscription.active", {
      metadata: { tenant_id: tenant },
      subscription_id: "sub_1",
      customer: { customer_id: "cus_1" },
      next_billing_date: "2027-01-12T00:00:00.000Z",
    }, now);
    expect(patch?.plan).toBe("pro");
    expect(patch?.status).toBe("active");
  });

  it("ignores a duplicate delivery and an unknown tenant", () => {
    const data = { metadata: { tenant_id: tenant }, subscription_id: "sub_1" };
    const first = applyBillingEvent({ claimed: true, tenantId: tenant, type: "subscription.renewed", data, now, current: { plan: "free", status: "active" } });
    const duplicate = applyBillingEvent({ claimed: false, tenantId: tenant, type: "subscription.renewed", data, now, current: { plan: "free", status: "active" } });
    const unknown = applyBillingEvent({ claimed: true, tenantId: null, type: "subscription.renewed", data: { metadata: {} }, now, current: { plan: "free", status: "active" } });
    expect(first.plan).toBe("pro");
    expect(duplicate.changed).toBe(false);
    expect(unknown.changed).toBe(false);
  });

  it("keeps pro on cancel and opens a three-day grace on hold", () => {
    const cancelled = patchForEvent("subscription.cancelled", { next_billing_date: "2027-01-01T00:00:00.000Z" }, now);
    const held = patchForEvent("subscription.on_hold", {}, now);
    expect(cancelled?.plan).toBe("pro");
    expect(cancelled?.status).toBe("canceled");
    expect(held?.status).toBe("on_hold");
    expect(held?.grace_until).toBe("2026-12-15T00:00:00.000Z");
  });
});
