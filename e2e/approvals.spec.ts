import { test } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.describe("approvals and quota", () => {
  test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run the browser checks.");

  test("an admin can open proposals and billing", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email ?? "");
    await page.getByLabel("Password").fill(password ?? "");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.goto("/app/proposals");
    await page.getByRole("heading", { name: "Proposals" }).waitFor();
    await page.goto("/app/settings/billing");
    await page.getByRole("heading", { name: "Billing" }).waitFor();
  });
});
