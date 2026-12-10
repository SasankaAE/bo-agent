import { test, expect } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test("login, import a CSV, and see it on the dashboard", async ({ page }) => {
  test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run the smoke test.");

  await page.goto("/login");
  await page.locator("#email").fill(email ?? "");
  await page.locator("#password").fill(password ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/app/);

  if (page.url().includes("/workspaces")) {
    await page.locator("#workspace-name").fill(`Smoke ${Date.now()}`);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/app$/);
  }

  await page.goto("/app/import");
  await page.locator('input[type="file"]').setInputFiles({
    name: "smoke.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,description,amount,category\n2026-12-02,Playwright coffee,-4.50,Food\n"),
  });
  await page.locator("#map-category").selectOption("category");
  await page.getByRole("button", { name: "Import rows" }).click();
  await expect(page.getByText(/Inserted 1/)).toBeVisible();

  await page.goto("/app?from=2026-12-01&to=2026-12-31");
  await expect(page.getByText("Food")).toBeVisible();
  await expect(page.getByText("4.50").first()).toBeVisible();
});
