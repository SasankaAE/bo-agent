import { describe, expect, it } from "vitest";
import { effectivePlan, evaluateQuota } from "./plans";

describe("plans", () => {
  it("blocks a free tenant at the token quota and allows pro", () => {
    expect(evaluateQuota("free", { tokens: 100_000, runs: 1 }).allowed).toBe(false);
    expect(evaluateQuota("pro", { tokens: 100_000, runs: 1 }).allowed).toBe(true);
  });

  it("keeps pro until cancellation ends, then downgrades", () => {
    const now = new Date("2026-12-20T00:00:00.000Z");
    expect(effectivePlan({ plan: "pro", status: "canceled", currentPeriodEnd: "2026-12-31T00:00:00.000Z", graceUntil: null }, now)).toBe("pro");
    expect(effectivePlan({ plan: "pro", status: "canceled", currentPeriodEnd: "2026-12-01T00:00:00.000Z", graceUntil: null }, now)).toBe("free");
  });

  it("keeps access during the three-day hold and drops it after", () => {
    const now = new Date("2026-12-20T00:00:00.000Z");
    expect(effectivePlan({ plan: "pro", status: "on_hold", currentPeriodEnd: null, graceUntil: "2026-12-22T00:00:00.000Z" }, now)).toBe("pro");
    expect(effectivePlan({ plan: "pro", status: "failed", currentPeriodEnd: null, graceUntil: "2026-12-19T00:00:00.000Z" }, now)).toBe("free");
  });
});
