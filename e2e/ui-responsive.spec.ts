import { test, expect } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

const widths = [375, 768, 1024, 1440] as const;

async function assertNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
}

test.describe("responsive shell layout", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run layout tests.");
    await page.goto("/login");
    await page.locator("#email").fill(email ?? "");
    await page.locator("#password").fill(password ?? "");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/app/);
  });

  for (const width of widths) {
    test(`empty chat at ${width}px has no horizontal scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/app");
      await expect(page.getByRole("heading", { name: /Build your budget in conversation/i })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.screenshot({ path: `test-results/ui-empty-chat-${width}.png`, fullPage: true });
    });
  }

  test("panel toggle at tablet and desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto("/app");
    await page.getByRole("button", { name: /budget panel|budget/i }).first().click();
    await expect(page.getByRole("heading", { name: "Budget" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: "test-results/ui-panel-open-1024.png", fullPage: true });
    await page.getByRole("button", { name: "Hide budget panel" }).click();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: "test-results/ui-panel-closed-1024.png", fullPage: true });
  });
});