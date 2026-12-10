import { describe, expect, it } from "vitest";
import {
  budgetInputMessage,
  budgetInputSchema,
  canInvite,
  canWrite,
  inviteSchema,
  nextPathSchema,
  safeNextPath,
  signupSchema,
  workspaceSchema,
} from "./index";

describe("schemas", () => {
  it("accepts a normal signup", () => {
    const parsed = signupSchema.parse({
      email: "ada@example.com",
      password: "correct-horse",
      displayName: "Ada",
    });
    expect(parsed.email).toBe("ada@example.com");
  });

  it("rejects short passwords and blank workspace names", () => {
    expect(signupSchema.safeParse({ email: "a@b.co", password: "short", displayName: "A" }).success).toBe(
      false,
    );
    expect(workspaceSchema.safeParse({ name: "   " }).success).toBe(false);
  });

  it("rejects owner invites and off-site redirects", () => {
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "owner" }).success).toBe(false);
    expect(nextPathSchema.safeParse("https://evil.example").success).toBe(false);
    expect(nextPathSchema.safeParse("//evil.example").success).toBe(false);
    expect(safeNextPath("https://evil.example")).toBe("/app");
    expect(safeNextPath("/invite/abc")).toBe("/invite/abc");
  });

  it("accepts any 3-letter currency and rejects a bad date range", () => {
    expect(
      budgetInputSchema.parse({
        name: "Home",
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
        currency: " lkr ",
      }).currency,
    ).toBe("LKR");
    const reversed = budgetInputSchema.safeParse({
      name: "Home",
      periodStart: "2026-12-31",
      periodEnd: "2026-01-01",
      currency: "EUR",
    });
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(budgetInputMessage(reversed.error)).toBe("The end date must be on or after the start date.");
    }
    const impossible = budgetInputSchema.safeParse({
      name: "Home",
      periodStart: "2026-02-31",
      periodEnd: "2026-03-01",
      currency: "EUR",
    });
    expect(impossible.success).toBe(false);
    if (!impossible.success) {
      expect(budgetInputMessage(impossible.error)).toBe("Enter a real start and end date.");
    }
    expect(
      budgetInputSchema.safeParse({
        name: "Home",
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
        currency: "US",
      }).success,
    ).toBe(false);
  });

  it("lets viewers read and blocks them from inviting", () => {
    expect(canWrite("viewer")).toBe(false);
    expect(canWrite("member")).toBe(true);
    expect(canInvite("admin")).toBe(true);
    expect(canInvite("member")).toBe(false);
  });
});
