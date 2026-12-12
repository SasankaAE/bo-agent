import { describe, expect, it } from "vitest";
import { AppError, errorResponse } from "./errors";

describe("quota http body", () => {
  it("returns 429 with the typed quota payload", async () => {
    const response = errorResponse(new AppError("QUOTA_EXCEEDED", "Monthly token quota is used up.", "2027-01-01T00:00:00.000Z"));
    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({
      code: "QUOTA_EXCEEDED",
      message: "Monthly token quota is used up.",
      resetAt: "2027-01-01T00:00:00.000Z",
      upgradeUrl: "/app/settings/billing",
    });
  });
});
