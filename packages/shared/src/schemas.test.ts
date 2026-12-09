import { describe, expect, it } from "vitest";
import {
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

  it("lets viewers read and blocks them from inviting", () => {
    expect(canWrite("viewer")).toBe(false);
    expect(canWrite("member")).toBe(true);
    expect(canInvite("admin")).toBe(true);
    expect(canInvite("member")).toBe(false);
  });
});
