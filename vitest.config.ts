import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["packages/shared/**/*.test.ts", "packages/agents/**/*.test.ts", "apps/web/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "rls",
          environment: "node",
          include: ["packages/db/tests/**/*.test.ts"],
          fileParallelism: false,
          testTimeout: 40_000,
          hookTimeout: 40_000,
        },
      },
    ],
  },
});
