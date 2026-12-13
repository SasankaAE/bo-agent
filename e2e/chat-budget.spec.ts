import { test, expect } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

function chunk(event: unknown): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

function stream(events: unknown[]): string {
  return `${events.map(chunk).join("")}data: [DONE]\n\n`;
}

const questions = {
  questions: [{ id: "currency", prompt: "Which currency should this budget use?", type: "single", options: ["USD", "EUR", "GBP", "INR"] }],
};

const plan = {
  name: "Monthly budget",
  currency: "USD",
  periodStart: "2026-12-01",
  periodEnd: "2026-12-31",
  lines: [{ category: "Housing", amount: 120000, rationale: "Covers rent.", locked: true }],
  savingsGoal: 30000,
  assumptions: ["Amounts are integer cents."],
  warnings: [],
};

test.describe("chat-first shell", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run the smoke test.");
    await page.goto("/login");
    await page.locator("#email").fill(email ?? "");
    await page.locator("#password").fill(password ?? "");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/app/);
  });

  test("answer budget questions, see the plan card, and attempt approval", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/chat", async (route) => {
      calls += 1;
      const events =
        calls === 1
          ? [
              { type: "start", messageId: "msg-1" },
              { type: "start-step" },
              { type: "text-start", id: "text-1" },
              { type: "text-delta", id: "text-1", delta: "Let's start with your currency." },
              { type: "text-end", id: "text-1" },
              { type: "tool-input-available", toolCallId: "ask-1", toolName: "ask_user", input: questions },
              { type: "finish-step" },
              { type: "finish" },
            ]
          : [
              { type: "start", messageId: "msg-2" },
              { type: "start-step" },
              { type: "text-start", id: "text-2" },
              { type: "text-delta", id: "text-2", delta: "Here is a plan to approve." },
              { type: "text-end", id: "text-2" },
              { type: "tool-input-available", toolCallId: "plan-1", toolName: "propose_budget_plan", input: { plan, reasoning: "Covers rent." } },
              {
                type: "tool-output-available",
                toolCallId: "plan-1",
                output: {
                  ok: true,
                  data: { proposalId: "11111111-1111-1111-1111-111111111111", status: "pending", kind: "create_budget", plan, warnings: [] },
                },
              },
              { type: "finish-step" },
              { type: "finish" },
            ];
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: stream(events),
      });
    });

    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Build your budget in conversation" })).toBeVisible();
    await page.getByRole("button", { name: "Help me build my first budget" }).click();
    await expect(page.getByText("Which currency should this budget use?")).toBeVisible();
    await page.getByRole("button", { name: "USD" }).click();
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText("Pending approval")).toBeVisible();
    await expect(page.getByText("Housing")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(
      page.getByText(/That proposal was not found|Approved\. Your live budget panel|Status:/),
    ).toBeVisible();
  });

  test("mobile drawer and budget sheet toggle", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app");
    await page.getByRole("button", { name: /toggle sidebar/i }).click();
    await expect(page.getByRole("link", { name: "New chat" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Budget" }).click();
    await expect(page.getByRole("heading", { name: "Budget" })).toBeVisible();
  });
});