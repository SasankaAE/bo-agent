import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          alias: {
            "@": path.resolve(import.meta.dirname, "apps/web/src"),
          },
        },
        test: {
          name: "unit",
          environment: "node",
          include: ["packages/shared/**/*.test.ts", "packages/agents/**/*.test.ts", "apps/web/**/*.test.ts"],
          server: {
            deps: {
              inline: ["@dodopayments/nextjs"],
            },
          },
        },
        define: {
          __dirname: JSON.stringify(path.resolve(import.meta.dirname)),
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
